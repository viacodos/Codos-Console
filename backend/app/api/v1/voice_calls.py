from datetime import datetime, timezone
import json
import math
import random
import secrets
import time
from typing import Any, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.services.voice_catalog import WHOLESALE_VOICE_COST_PER_MIN
from app.services.voice_access import active_tier
from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.user import User
from app.models.call_colleague import CcAppointment, CcCallLog, CcTenant
from app.services import booking_tools
from app.services.vapi_service import fetch_vapi_calls
from app.api.v1.voice_common import _enforce_post_call_quota, _find_tenant, _get_accessible_tenant_ids, _is_admin, _require_tenant_access, _resolve_month_bounds, _serialize_appointment, _serialize_call, _tenant_load_options

router = APIRouter(tags=["CallColleague.ai"])


def _parse_iso_utc_naive(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    try:
        stamp = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return stamp.astimezone(timezone.utc).replace(tzinfo=None) if stamp.tzinfo else stamp
    except ValueError:
        return None


def _extract_call_telemetry(data: dict[str, Any], source: str) -> dict[str, Any]:
    """Extract non-billing Milestone 2 telemetry while preserving unknown values as None."""
    call_type = str(data.get("type") or "").strip()
    if call_type == "inboundPhoneCall":
        direction = "inbound"
    elif call_type == "outboundPhoneCall":
        direction = "outbound"
    else:
        direction = None

    raw_reason = data.get("endedReason")
    end_reason = str(raw_reason).strip()[:80] if raw_reason else None
    reason_lower = (end_reason or "").lower()

    transfer_attempted: Optional[bool] = None
    transfer_completed: Optional[bool] = None
    if "forwarded-call" in reason_lower or "assistant-forwarded-call" in reason_lower:
        transfer_attempted = True
        transfer_completed = True
    elif "transfer" in reason_lower:
        transfer_attempted = True
        if "fail" in reason_lower or "error" in reason_lower:
            transfer_completed = False
        elif "complete" in reason_lower or "success" in reason_lower:
            transfer_completed = True

    return {
        "direction": direction,
        "started_at": _parse_iso_utc_naive(data.get("startedAt")),
        "answered_at": _parse_iso_utc_naive(data.get("answeredAt")),
        "ended_at": _parse_iso_utc_naive(data.get("endedAt")),
        "end_reason": end_reason,
        "transfer_attempted": transfer_attempted,
        "transfer_completed": transfer_completed,
        "outcome_source": source[:32],
    }


def _backfill_null_telemetry(row: CcCallLog, telemetry: dict[str, Any]) -> bool:
    """Idempotently fill only NULL Milestone 2 telemetry columns without altering billing fields."""
    changed = False
    for field, value in telemetry.items():
        if value is not None and getattr(row, field, None) is None:
            setattr(row, field, value)
            changed = True
    return changed


def call_time(data):
    raw = data.get("endedAt") or data.get("startedAt") or data.get("createdAt")
    parsed = _parse_iso_utc_naive(raw)
    if parsed is not None:
        return parsed
    return datetime.utcnow()


def is_missed(data, seconds):
    reason = str(data.get("endedReason") or "").lower()
    return (not seconds or reason in {"customer-did-not-answer", "customer-busy", "customer-did-not-pick-up"}
            or "failed" in reason or reason.endswith("-error"))


@router.post("/webhooks/call-colleague")
async def vapi_webhook_receiver(
    request: Request,
    x_vapi_secret: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    # Secret is mandatory whenever configured, and fail-closed on public HTTPS deployments.
    if settings.VAPI_WEBHOOK_SECRET:
        if not x_vapi_secret or not secrets.compare_digest(
            x_vapi_secret, settings.VAPI_WEBHOOK_SECRET
        ):
            raise HTTPException(status_code=401, detail="Invalid webhook secret")
    elif settings.cc_live:
        raise HTTPException(
            status_code=503,
            detail="VAPI_WEBHOOK_SECRET must be configured in production.",
        )

    body = await request.json()
    message = body.get("message") or {}
    msg_type = message.get("type")
    if not msg_type:
        return {"ok": True}

    call_obj = message.get("call") or {}
    assistant_id = call_obj.get("assistantId")
    inbound_number = (call_obj.get("phoneNumber") or {}).get("number")

    tenant = await _find_tenant(db, agent_id=assistant_id, phone_number=inbound_number)
    # Never fall back to another tenant: an unmatched call must not touch any client's data.
    if not tenant:
        if msg_type == "tool-calls":
            tool_calls = message.get("toolCallList") or message.get("toolCalls") or []
            return {
                "results": [
                    {
                        "toolCallId": tc.get("id", ""),
                        "result": json.dumps(
                            {"success": False, "message": "This business is not configured. Apologise and offer to take a message."}
                        ),
                    }
                    for tc in tool_calls
                ]
            }
        return {"ok": True, "ignored": "unknown tenant"}

    if settings.cc_live and msg_type in ("assistant-request", "tool-calls"):
        await active_tier(db, tenant.user_id)
    if msg_type == "assistant-request":
        credit = await _enforce_post_call_quota(db, tenant)
        if not tenant.agent_active and not credit["exhausted"]:
            return {
                "error": f"{tenant.business_name} AI receptionist is currently paused. Please leave a message after the tone."
            }
        if credit["exhausted"]:
            return {
                "error": f"{tenant.business_name} has reached its monthly voice credit limit. Please contact the business directly."
            }
        return {
            "assistantId": (tenant.vapi_assistant_id or assistant_id),
            "assistantOverrides": {
                "maxDurationSeconds": credit["maxCallDurationSeconds"],
                "silenceTimeoutSeconds": settings.VAPI_SILENCE_TIMEOUT_SECONDS,
            },
        }

    if msg_type == "tool-calls" and tenant:
        tool_calls = message.get("toolCallList") or message.get("toolCalls") or []
        results: list[dict[str, str]] = []

        for tc in tool_calls:
            tc_id = tc.get("id", "")
            fn = tc.get("function") or {}
            fn_name = fn.get("name")
            raw_args = fn.get("arguments")
            if isinstance(raw_args, str):
                try:
                    args = json.loads(raw_args)
                except Exception:
                    args = {}
            elif isinstance(raw_args, dict):
                args = raw_args
            else:
                args = {}

            customer = call_obj.get("customer") or {}
            if fn_name == "check_calendar_availability":
                out = await booking_tools.check_availability(db, tenant, args)
            elif fn_name == "book_appointment":
                out = await booking_tools.book_appointment(db, tenant, args, customer)
            elif fn_name == "cancel_appointment":
                out = await booking_tools.cancel_appointment(db, tenant, args, customer)
            else:
                out = {"success": False, "message": f"Unknown tool: {fn_name}"}
            results.append({"toolCallId": tc_id, "result": json.dumps(out)})

        return {"results": results}

    if msg_type == "end-of-call-report" and tenant:
        if call_obj.get("type") == "webCall":
            return {"ignored": "sandbox"}
        call_id = call_obj.get("id")
        if not call_id:
            raise HTTPException(422, "Call report requires a provider call ID")
        await db.scalar(select(CcTenant.id).where(CcTenant.id == tenant.id).with_for_update())
        telemetry = _extract_call_telemetry({**call_obj, **message}, source="webhook")
        existing = (await db.execute(select(CcCallLog).where(CcCallLog.id == call_id))).scalar_one_or_none()
        if existing is not None:
            if _backfill_null_telemetry(existing, telemetry):
                await db.commit()
        else:
            duration_sec = _compute_call_duration_seconds({**call_obj, **message})
            mins, secs = divmod(duration_sec, 60)
            missed = is_missed(message, duration_sec)
            billed_mins = 0 if missed else math.ceil(duration_sec / 60)
            raw_cost = message.get("cost")
            est_cost = (
                round(float(raw_cost), 4)
                if raw_cost is not None and float(raw_cost) > 0
                else round(billed_mins * WHOLESALE_VOICE_COST_PER_MIN, 4)
            )
            artifact = message.get("artifact") or {}
            artifact_msgs = artifact.get("messages") or []

            if artifact_msgs:
                transcript = [
                    {
                        "role": "user" if m.get("role") == "user" else "agent",
                        "text": str(m.get("message") or m.get("content") or ""),
                    }
                    for m in artifact_msgs
                    if m.get("role") in ("assistant", "bot", "user")
                ]
            else:
                transcript = [
                    {
                        "role": "user" if line.lower().startswith("user") else "agent",
                        "text": line.split(":", 1)[-1].strip(),
                    }
                    for line in str(message.get("transcript") or "").splitlines()
                    if line.strip()
                ]

            summary = str(message.get("summary") or "Inbound call handled by CallColleague AI.")
            lower_sum = summary.lower()
            call_status = (
                "transferred"
                if "transfer" in lower_sum
                else "booked"
                if ("book" in lower_sum or "confirm" in lower_sum)
                else "missed"
                if missed
                else "completed"
            )

            customer = call_obj.get("customer") or {}
            db.add(
                CcCallLog(
                    id=call_id,
                    tenant_id=tenant.id,
                    vapi_call_id=call_id,
                    caller_name=customer.get("name") or "Inbound Caller",
                    caller_phone=customer.get("number") or "Private Number",
                    created_at=call_time({**call_obj, **message}),
                    timestamp_label=call_time({**call_obj, **message}).strftime("%b %d, %H:%M UTC"),
                    duration=f"{mins}m {secs}s",
                    duration_seconds=duration_sec,
                    billed_minutes=billed_mins,
                    estimated_cost_usd=est_cost,
                    status="missed" if missed else call_status,
                    sentiment="urgent" if "urgent" in lower_sum else "positive",
                    summary=summary,
                    recording_url=(message.get("recordingUrl") or artifact.get("recordingUrl")) if settings.CC_RECORDING_ENABLED else None,
                    transcript=transcript if settings.CC_ARTIFACT_RETENTION_DAYS else [],
                    **telemetry,
                )
            )
            await db.commit()

        credit = await _enforce_post_call_quota(db, tenant)
        return {
            "received": True,
            "callId": call_id,
            "creditExhausted": credit["exhausted"],
            "remainingMinutes": credit["remainingMinutes"],
        }

    return {"ok": True}


def _compute_call_duration_seconds(vc: dict[str, Any]) -> int:
    if vc.get("durationSeconds") is not None:
        try:
            return max(0, math.ceil(float(vc["durationSeconds"])))
        except (TypeError, ValueError, OverflowError):
            pass
    started_raw = vc.get("startedAt")
    ended_raw = vc.get("endedAt")
    if started_raw and ended_raw:
        try:
            s_dt = datetime.fromisoformat(str(started_raw).replace("Z", "+00:00"))
            e_dt = datetime.fromisoformat(str(ended_raw).replace("Z", "+00:00"))
            return max(0, math.ceil((e_dt - s_dt).total_seconds()))
        except ValueError:
            pass
    return 0


async def _sync_vapi_calls_for_tenant(db: AsyncSession, tenant: CcTenant) -> None:
    """Pull completed calls from Vapi REST API and upsert missing rows into cc_call_logs."""
    assistant_id = tenant.vapi_assistant_id
    if (
        not assistant_id
        or assistant_id.startswith("ag_demo_")
        or assistant_id.startswith("usr_")
    ):
        return

    _, month_start, _ = _resolve_month_bounds(None)
    created_at_ge = month_start.strftime("%Y-%m-%dT%H:%M:%SZ") if month_start else None
    raw_calls = await fetch_vapi_calls(
        assistant_id, limit=100, created_at_ge=created_at_ge
    )
    if not raw_calls:
        return

    await db.scalar(select(CcTenant.id).where(CcTenant.id == tenant.id).with_for_update())
    added = False
    for vc in raw_calls:
        if vc.get("status") != "ended" and not vc.get("endedAt"):
            continue
        call_id = vc.get("id")
        if not call_id or vc.get("type") == "webCall":
            continue

        telemetry = _extract_call_telemetry(vc, source="vapi_sync")
        existing = (
            await db.execute(
                select(CcCallLog).where(
                    or_(CcCallLog.id == call_id, CcCallLog.vapi_call_id == call_id)
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            if _backfill_null_telemetry(existing, telemetry):
                added = True
            continue

        duration_sec = _compute_call_duration_seconds(vc)
        mins, secs = divmod(duration_sec, 60)
        missed = is_missed(vc, duration_sec)
        billed_mins = 0 if missed else math.ceil(duration_sec / 60)
        raw_cost = vc.get("cost")
        est_cost = (
            round(float(raw_cost), 4)
            if raw_cost is not None and float(raw_cost) > 0
            else round(billed_mins * WHOLESALE_VOICE_COST_PER_MIN, 4)
        )

        artifact = vc.get("artifact") or {}
        analysis = vc.get("analysis") or {}
        raw_msgs = artifact.get("messages") or vc.get("messages") or []
        if raw_msgs:
            transcript = [
                {
                    "role": "user" if m.get("role") == "user" else "agent",
                    "text": str(m.get("message") or m.get("content") or ""),
                }
                for m in raw_msgs
                if m.get("role") in ("assistant", "bot", "user")
                and str(m.get("message") or m.get("content") or "").strip()
            ]
        else:
            transcript = [
                {
                    "role": "user" if line.lower().startswith("user") else "agent",
                    "text": line.split(":", 1)[-1].strip(),
                }
                for line in str(artifact.get("transcript") or vc.get("transcript") or "").splitlines()
                if line.strip()
            ]

        summary = str(
            analysis.get("summary")
            or vc.get("summary")
            or artifact.get("summary")
            or "Live Vapi voice call handled by AI receptionist."
        )
        lower_sum = summary.lower()
        call_status = (
            "transferred"
            if "transfer" in lower_sum
            else "booked"
            if ("book" in lower_sum or "confirm" in lower_sum)
            else "missed"
            if missed
            else "completed"
        )

        customer = vc.get("customer") or {}
        caller_phone = customer.get("number") or (
            "WebRTC Browser Call" if vc.get("type") == "webCall" else "Inbound Caller"
        )
        caller_name = customer.get("name") or (
            "Web Test Caller" if vc.get("type") == "webCall" else "Inbound Caller"
        )
        recording_url = artifact.get("recordingUrl") or vc.get("recordingUrl")

        ts_label = "Synced from Vapi"
        ended_raw = vc.get("endedAt") or vc.get("createdAt")
        if ended_raw:
            try:
                ended_dt = datetime.fromisoformat(str(ended_raw).replace("Z", "+00:00"))
                ts_label = ended_dt.strftime("%b %d, %H:%M UTC")
            except ValueError:
                pass

        db.add(
            CcCallLog(
                id=str(call_id)[:64],
                tenant_id=tenant.id,
                vapi_call_id=str(call_id)[:100],
                caller_name=str(caller_name)[:160],
                caller_phone=str(caller_phone)[:40],
                created_at=call_time(vc),
                timestamp_label=ts_label[:80],
                duration=f"{mins}m {secs:02d}s",
                duration_seconds=duration_sec,
                billed_minutes=billed_mins,
                estimated_cost_usd=est_cost,
                status="missed" if missed else call_status,
                sentiment="urgent" if "urgent" in lower_sum else "positive",
                summary=summary,
                recording_url=recording_url if settings.CC_RECORDING_ENABLED else None,
                transcript=transcript if settings.CC_ARTIFACT_RETENTION_DAYS else [],
                **telemetry,
            )
        )
        added = True

    if added:
        await db.commit()
        await _enforce_post_call_quota(db, tenant)


@router.get("/calls")
async def list_calls(
    tenantId: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    target_tenant = None
    owned_ids: Optional[list[str]] = None
    if tenantId:
        target_tenant = await _require_tenant_access(db, tenantId, user)
    elif _is_admin(user):
        latest_res = await db.execute(
            select(CcTenant)
            .options(*_tenant_load_options())
            .order_by(CcTenant.created_at.desc())
            .limit(1)
        )
        target_tenant = latest_res.scalar_one_or_none()
    else:
        owned_ids = await _get_accessible_tenant_ids(db, user)
        if not owned_ids:
            return {"calls": []}
        latest_res = await db.execute(
            select(CcTenant)
            .options(*_tenant_load_options())
            .where(CcTenant.id.in_(owned_ids))
            .order_by(CcTenant.created_at.desc())
            .limit(1)
        )
        target_tenant = latest_res.scalar_one_or_none()

    if target_tenant:
        try:
            await _sync_vapi_calls_for_tenant(db, target_tenant)
        except Exception:
            pass

    stmt = select(CcCallLog).order_by(CcCallLog.created_at.desc())
    if target_tenant and tenantId:
        stmt = stmt.where(CcCallLog.tenant_id == target_tenant.id)
    elif owned_ids is not None:
        stmt = stmt.where(CcCallLog.tenant_id.in_(owned_ids))
    res = await db.execute(stmt)
    return {"calls": [_serialize_call(c) for c in res.scalars().all()]}


@router.post("/calls", status_code=status.HTTP_201_CREATED)
async def simulate_call(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    if settings.cc_live:
        raise HTTPException(403, "Simulations are only available in development")
    body = await request.json() if await request.body() else {}
    requested_tid = (body.get("tenantId") or "").strip() or None
    if requested_tid:
        tenant = await _require_tenant_access(db, requested_tid, user)
    else:
        stmt = select(CcTenant).options(*_tenant_load_options())
        if not _is_admin(user):
            stmt = stmt.where(
                CcTenant.user_id == user.id
            )
        first_res = await db.execute(stmt.order_by(CcTenant.created_at.desc()).limit(1))
        tenant = first_res.scalar_one_or_none()
    if not tenant:
        raise HTTPException(status_code=404, detail="No tenant found")

    first_srv = tenant.services[0] if tenant.services else None
    srv_name = first_srv.name if first_srv else "Consultation"
    srv_price = float(first_srv.price) if first_srv else 85.0
    srv_dur = first_srv.duration_minutes if first_srv else 45
    srv_staff = (first_srv.staff_member if first_srv else None) or "Lead Specialist"

    caller = random.choice(
        ["Olivia Rodrigo", "Liam Neeson", "Noah Patel", "Emma Stone", "Lucas Gray"]
    )
    phone = f"+1 (555) {random.randint(200, 899)}-{random.randint(1000, 9999)}"
    now_ms = int(time.time() * 1000)

    new_call = CcCallLog(
        id=f"call_{now_ms}",
        tenant_id=tenant.id,
        vapi_call_id=f"call_{now_ms}",
        caller_name=caller,
        caller_phone=phone,
        timestamp_label="Just now",
        duration="1m 24s",
        duration_seconds=84,
        billed_minutes=2,
        estimated_cost_usd=round(2 * WHOLESALE_VOICE_COST_PER_MIN, 4),
        status="booked",
        sentiment="positive",
        service_requested=f"{srv_name} (${int(srv_price)})",
        summary=(
            f"Live simulated call: {caller} inquired about {srv_name}. "
            f"AI confirmed Tomorrow at 2:00 PM with {srv_staff} and sent SMS confirmation."
        ),
        transcript=[
            {
                "role": "agent",
                "text": f"Hi! Thank you for calling {tenant.business_name}. This is {tenant.voice_persona.get('name', 'Sophia')}. How can I help you today?",
            },
            {
                "role": "user",
                "text": f"Hi! I'd like to book {srv_name} for tomorrow afternoon if possible.",
            },
            {
                "role": "agent",
                "text": f"All set, {caller}! You are confirmed for tomorrow at 2:00 PM with {srv_staff}. I've sent an SMS reminder to {phone}.",
            },
        ],
    )

    new_appt = CcAppointment(
        id=f"apt_{now_ms}",
        tenant_id=tenant.id,
        client_name=caller,
        client_phone=phone,
        service_name=srv_name,
        staff_member=srv_staff,
        date_time="Tomorrow, 2:00 PM",
        duration_minutes=srv_dur,
        price=srv_price,
        status="confirmed",
        booked_via="AI Voice Receptionist",
    )

    db.add(new_call)
    db.add(new_appt)
    await db.commit()

    return {"call": _serialize_call(new_call), "appointment": _serialize_appointment(new_appt)}
