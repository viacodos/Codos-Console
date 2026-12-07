from collections import defaultdict
from datetime import datetime, timedelta, timezone
import hashlib
import json
import math
import random
import re
import secrets
import time
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.user import User, UserServiceSubscription
from app.models.call_colleague import (
    CcAppointment,
    CcCallLog,
    CcDepartment,
    CcKnowledgeFaq,
    CcMinuteRecharge,
    CcOperatingHour,
    CcService,
    CcTenant,
    CcVoiceApiKey,
)
from app.services import booking_tools, google_calendar, twilio_telephony
from app.services.vapi_service import (
    _is_cross_country_transfer,
    _resolve_country_dial_prefix,
    bind_vapi_phone_number,
    build_vapi_assistant_dto,
    create_vapi_assistant,
    delete_vapi_assistant,
    dispatch_vapi_outbound_call,
    fetch_vapi_calls,
    normalize_e164,
    update_vapi_assistant,
)

router = APIRouter(tags=["CallColleague.ai"])

PLAN_USAGE_CONFIG: dict[str, dict[str, Any]] = {
    "starter": {
        "label": "Starter",
        "monthlyPrice": 99.0,
        "annualMonthlyPrice": 84.0,
        "limitMinutes": 350,
        "overageRate": 0.30,
    },
    "growth": {
        "label": "Growth",
        "monthlyPrice": 199.0,
        "annualMonthlyPrice": 169.0,
        "limitMinutes": 900,
        "overageRate": 0.25,
    },
    "enterprise": {
        "label": "Pro Enterprise",
        "monthlyPrice": 399.0,
        "annualMonthlyPrice": 339.0,
        "limitMinutes": 2000,
        "overageRate": 0.22,
    },
}

RECHARGE_PACK_CATALOG: dict[str, dict[str, Any]] = {
    "pack_100": {"name": "Starter Top-Up", "minutes": 100, "price": 25.0},
    "pack_250": {"name": "Growth Top-Up", "minutes": 250, "price": 59.0},
    "pack_500": {"name": "Scale Top-Up", "minutes": 500, "price": 110.0},
}

WHOLESALE_VOICE_COST_PER_MIN = 0.12


def _tenant_load_options():
    return (
        selectinload(CcTenant.operating_hours),
        selectinload(CcTenant.services),
        selectinload(CcTenant.departments),
        selectinload(CcTenant.knowledge_faqs),
    )


def _serialize_tenant(t: CcTenant) -> dict[str, Any]:
    return {
        "id": t.id,
        "email": t.email,
        "businessName": t.business_name,
        "industry": t.industry,
        "customIndustry": getattr(t, "custom_industry", None) or "",
        "virtualPhoneNumber": t.virtual_phone_number or "+1 (888) 412-9940",
        "agentActive": t.agent_active,
        "planTier": t.plan_tier,
        "timezone": t.timezone,
        "voicePersona": t.voice_persona,
        "llmProvider": getattr(t, "llm_provider", None) or "openai",
        "llmModel": getattr(t, "llm_model", None) or "gpt-4o-mini",
        "vapiAssistantId": t.vapi_assistant_id or t.id,
        "vapiPhoneNumberId": t.vapi_phone_number_id,
        "twilioPhoneSid": t.twilio_phone_sid,
        "phoneCountry": t.phone_country or "US",
        "telephonySetupType": t.telephony_setup_type,
        "forwardingNumber": t.forwarding_number or "",
        "selectedCarrierId": t.selected_carrier_id or "dialog_sl",
        "isNumberVerified": t.is_number_verified,
        "sipConfig": t.sip_config,
        "googleCalendarConnected": t.google_calendar_connected,
        "calendarEmail": t.calendar_email or "",
        "rechargeMinutesBalance": int(getattr(t, "recharge_minutes_balance", 0) or 0),
        "operatingHours": [
            {
                "day": h.day,
                "openTime": h.open_time,
                "closeTime": h.close_time,
                "isClosed": h.is_closed,
            }
            for h in t.operating_hours
        ],
        "services": [
            {
                "id": s.id.replace(f"{t.id}_", ""),
                "name": s.name,
                "staffMember": s.staff_member,
                "price": float(s.price),
                "durationMinutes": s.duration_minutes,
                "description": s.description,
            }
            for s in t.services
        ],
        "departments": [
            {
                "id": d.id.replace(f"{t.id}_", ""),
                "name": d.name,
                "phoneNumber": d.phone_number,
                "description": d.description,
                "keypadDigit": getattr(d, "keypad_digit", None) or None,
            }
            for d in t.departments
        ],
        "knowledgeFaqs": [
            {
                "id": f.id.replace(f"{t.id}_", ""),
                "category": f.category,
                "question": f.question,
                "answer": f.answer,
            }
            for f in t.knowledge_faqs
        ],
    }


def _serialize_call(c: CcCallLog) -> dict[str, Any]:
    return {
        "id": c.id,
        "tenantId": c.tenant_id,
        "callerName": c.caller_name,
        "callerPhone": c.caller_phone,
        "timestamp": c.timestamp_label,
        "duration": c.duration,
        "durationSeconds": int(getattr(c, "duration_seconds", 60) or 60),
        "billedMinutes": int(getattr(c, "billed_minutes", 1) or 1),
        "estimatedCostUsd": float(getattr(c, "estimated_cost_usd", 0) or 0),
        "createdAt": c.created_at.isoformat() if getattr(c, "created_at", None) else None,
        "status": c.status,
        "sentiment": c.sentiment,
        "serviceRequested": c.service_requested,
        "summary": c.summary,
        "recordingUrl": c.recording_url,
        "transcript": c.transcript,
    }


def _serialize_appointment(a: CcAppointment) -> dict[str, Any]:
    return {
        "id": a.id,
        "tenantId": a.tenant_id,
        "clientName": a.client_name,
        "clientPhone": a.client_phone,
        "serviceName": a.service_name,
        "staffMember": a.staff_member,
        "dateTime": a.date_time,
        "durationMinutes": a.duration_minutes,
        "price": float(a.price),
        "status": a.status,
        "bookedVia": a.booked_via,
    }


async def _find_tenant(
    db: AsyncSession, agent_id: Optional[str] = None, phone_number: Optional[str] = None
) -> Optional[CcTenant]:
    res = await db.execute(select(CcTenant).options(*_tenant_load_options()))
    tenants = res.scalars().all()
    target_digits = "".join(ch for ch in (phone_number or "") if ch.isdigit())

    for t in tenants:
        if agent_id and (t.id == agent_id or t.vapi_assistant_id == agent_id):
            return t
        if target_digits and t.virtual_phone_number:
            t_digits = "".join(ch for ch in t.virtual_phone_number if ch.isdigit())
            if t_digits == target_digits:
                return t
    return None


# ---------------------------------------------------------------------------
# 1. Agent Provisioning & Live Vapi Brain Sync
# ---------------------------------------------------------------------------
_sandbox_ip_hits: dict[str, list[float]] = defaultdict(list)


def _get_client_ip(request: Request) -> str:
    """Extracts the caller IP address, honoring reverse-proxy forwarding headers."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    return request.client.host if request.client else "unknown"


def _check_and_record_sandbox_rate_limit(client_ip: str) -> tuple[bool, int, int]:
    """Enforces a sliding-window per-IP limit on Step 5 free voice sandbox calls."""
    now = time.time()
    window = settings.SANDBOX_RATE_LIMIT_WINDOW_SECONDS
    limit = settings.SANDBOX_RATE_LIMIT_MAX_PER_DAY
    cutoff = now - window

    # Opportunistically prune stale entries if cache grows large
    if len(_sandbox_ip_hits) > 512:
        for ip in list(_sandbox_ip_hits.keys()):
            kept = [ts for ts in _sandbox_ip_hits[ip] if ts > cutoff]
            if kept:
                _sandbox_ip_hits[ip] = kept
            else:
                _sandbox_ip_hits.pop(ip, None)

    hits = [ts for ts in _sandbox_ip_hits.get(client_ip, []) if ts > cutoff]
    if len(hits) >= limit:
        _sandbox_ip_hits[client_ip] = hits
        retry_after = max(1, int(window - (now - hits[0])))
        return False, 0, retry_after

    hits.append(now)
    _sandbox_ip_hits[client_ip] = hits
    remaining = max(0, limit - len(hits))
    return True, remaining, 0


@router.post("/agents/sandbox-config")
async def compile_sandbox_config(request: Request, response: Response):
    """Compiles transient Step 1-5 wizard state into a capped Vapi WebRTC sandbox DTO."""
    client_ip = _get_client_ip(request)
    allowed, remaining, retry_after = _check_and_record_sandbox_rate_limit(client_ip)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Daily free sandbox limit reached ({settings.SANDBOX_RATE_LIMIT_MAX_PER_DAY} "
                "voice tests per 24 hours). Deploy your agent to unlock live calls, or try again later."
            ),
            headers={"Retry-After": str(retry_after)},
        )

    payload = await request.json()
    webhook_url = f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague"
    dto = build_vapi_assistant_dto(payload, webhook_url)
    dto["maxDurationSeconds"] = settings.VAPI_SANDBOX_MAX_DURATION_SECONDS
    dto["silenceTimeoutSeconds"] = settings.VAPI_SILENCE_TIMEOUT_SECONDS
    response.headers["X-Sandbox-Remaining"] = str(remaining)
    response.headers["X-Sandbox-Limit"] = str(settings.SANDBOX_RATE_LIMIT_MAX_PER_DAY)
    return dto


@router.get("/agents")
async def list_agents(db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(CcTenant)
        .options(*_tenant_load_options())
        .order_by(CcTenant.created_at.desc())
    )
    return {"agents": [_serialize_tenant(t) for t in res.scalars().all()]}


@router.post("/agents/provision", status_code=status.HTTP_201_CREATED)
async def provision_agent(request: Request, db: AsyncSession = Depends(get_db),
                          user: User = Depends(get_current_active_user)):
    subscription = await db.scalar(select(UserServiceSubscription).where(
        UserServiceSubscription.user_id == user.id,
        UserServiceSubscription.service_type == "call_colleague",
        UserServiceSubscription.status == "active"))
    if subscription is None:
        raise HTTPException(status_code=403, detail="An active Call Colleague subscription is required")
    payload = await request.json()
    business_name = (payload.get("businessName") or "").strip()
    if not business_name:
        raise HTTPException(
            status_code=400, detail="businessName is required to provision a Vapi agent."
        )

    webhook_url = f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague"
    assistant_dto = build_vapi_assistant_dto(payload, webhook_url)

    try:
        created = await create_vapi_assistant(assistant_dto)
    except ValueError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    agent_id = created["id"]

    # Phone number or SIP binding
    random_digits = random.randint(1000, 9999)
    telephony_type = payload.get("telephonySetupType", "new_dedicated_number")
    selected_phone = (payload.get("selectedPhoneNumber") or "").strip()
    phone_country = (payload.get("phoneCountry") or "US").upper()
    byo_twilio = payload.get("byoTwilio") or {}
    assigned_number = (
        selected_phone
        or (
            f"+1 (888) 412-{random_digits}"
            if telephony_type == "new_dedicated_number"
            else f"+1 (800) 945-{random_digits}"
        )
    )
    vapi_phone_id: Optional[str] = None
    twilio_phone_sid: Optional[str] = None
    sip_cfg = payload.get("sipConfig") or {"sipUri": "", "authUsername": "", "transport": "TLS"}
    sip_endpoint_uri = (
        sip_cfg.get("sipUri") or f"sip:{agent_id}@sip.vapi.ai;transport=tls"
        if telephony_type == "sip_pbx_trunk"
        else None
    )

    if telephony_type in ("new_dedicated_number", "call_forwarding"):
        byo_sid = (byo_twilio.get("accountSid") or "").strip()
        byo_token = (byo_twilio.get("authToken") or "").strip()
        byo_num = (byo_twilio.get("phoneNumber") or "").strip()

        if byo_sid and byo_token and byo_num:
            assigned_number = byo_num
            phone_data = await bind_vapi_phone_number(
                agent_id,
                business_name,
                phone_number=byo_num,
                twilio_sid=byo_sid,
                twilio_token=byo_token,
            )
            if phone_data:
                vapi_phone_id = phone_data.get("id")
        elif selected_phone:
            try:
                purchased = await twilio_telephony.purchase_twilio_number(
                    selected_phone, phone_country, business_name
                )
            except RuntimeError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            twilio_phone_sid = purchased.get("sid")
            assigned_number = purchased["phoneNumber"]
            if purchased["mode"] == "twilio":
                phone_data = await bind_vapi_phone_number(
                    agent_id, business_name, phone_number=assigned_number
                )
                if phone_data:
                    vapi_phone_id = phone_data.get("id")
            else:
                phone_data = await bind_vapi_phone_number(agent_id, business_name)
                if phone_data:
                    vapi_phone_id = phone_data.get("id")
                    if phone_data.get("number"):
                        assigned_number = phone_data["number"]
        else:
            phone_data = await bind_vapi_phone_number(agent_id, business_name)
            if phone_data:
                vapi_phone_id = phone_data.get("id")
                if phone_data.get("number"):
                    assigned_number = phone_data["number"]

    tenant = CcTenant(
        id=agent_id,
        user_id=user.id,
        email=user.email,
        business_name=business_name,
        industry=payload.get("industry", "salon"),
        custom_industry=(str(payload.get("customIndustry") or "").strip()[:120] or None),
        timezone=payload.get("timezone", "America/New_York"),
        plan_tier=payload.get("planTier", "growth"),
        agent_active=True,
        voice_persona=payload.get("voicePersona") or {},
        llm_provider=(payload.get("llmProvider") or "openai").strip().lower(),
        llm_model=(payload.get("llmModel") or "gpt-4o-mini").strip(),
        vapi_assistant_id=agent_id,
        vapi_phone_number_id=vapi_phone_id,
        virtual_phone_number=assigned_number,
        twilio_phone_sid=twilio_phone_sid,
        phone_country=phone_country,
        telephony_setup_type=telephony_type,
        forwarding_number=payload.get("forwardingNumber", ""),
        selected_carrier_id=payload.get("selectedCarrierId", "dialog_sl"),
        is_number_verified=bool(payload.get("isNumberVerified", False)),
        sip_config=sip_cfg,
        google_calendar_connected=False,  # only true after a real OAuth connect
        calendar_email="",
    )
    db.add(tenant)
    await db.flush()

    for h in payload.get("operatingHours") or []:
        db.add(
            CcOperatingHour(
                id=f"{agent_id}_{h['day']}"[:64],
                tenant_id=agent_id,
                day=h["day"],
                open_time=h["openTime"],
                close_time=h["closeTime"],
                is_closed=bool(h.get("isClosed", False)),
            )
        )

    for s in payload.get("services") or []:
        db.add(
            CcService(
                id=f"{agent_id}_{s['id']}"[:64],
                tenant_id=agent_id,
                name=s["name"],
                staff_member=s.get("staffMember"),
                price=float(s.get("price", 0)),
                duration_minutes=int(s.get("durationMinutes", 30)),
                description=s.get("description", ""),
            )
        )

    for d in payload.get("departments") or []:
        raw_digit = str(d.get("keypadDigit") or "").strip()[:4]
        db.add(
            CcDepartment(
                id=f"{agent_id}_{d['id']}"[:64],
                tenant_id=agent_id,
                name=d["name"],
                phone_number=d["phoneNumber"],
                description=d.get("description", ""),
                keypad_digit=raw_digit or None,
            )
        )

    for f in payload.get("knowledgeFaqs") or []:
        db.add(
            CcKnowledgeFaq(
                id=f"{agent_id}_{f['id']}"[:64],
                tenant_id=agent_id,
                category=f.get("category", "policy"),
                question=f["question"],
                answer=f["answer"],
            )
        )

    await db.commit()

    return {
        "agentId": agent_id,
        "virtualPhoneNumber": assigned_number,
        "sipEndpointUri": sip_endpoint_uri,
        "status": "active",
    }


@router.get("/agents/{agent_id}")
async def get_agent(agent_id: str, db: AsyncSession = Depends(get_db)):
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")
    return _serialize_tenant(tenant)


@router.patch("/agents/{agent_id}")
async def update_agent(
    agent_id: str, request: Request, db: AsyncSession = Depends(get_db)
):
    updates = await request.json()
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")

    if "businessName" in updates:
        tenant.business_name = updates["businessName"]
    if "industry" in updates:
        tenant.industry = updates["industry"]
    if "customIndustry" in updates:
        tenant.custom_industry = (
            str(updates["customIndustry"] or "").strip()[:120] or None
        )
    if "timezone" in updates:
        tenant.timezone = updates["timezone"]
    if "planTier" in updates:
        tenant.plan_tier = updates["planTier"]
    if "agentActive" in updates:
        tenant.agent_active = bool(updates["agentActive"])
    if "voicePersona" in updates:
        tenant.voice_persona = updates["voicePersona"]
    if "llmProvider" in updates and updates["llmProvider"]:
        tenant.llm_provider = str(updates["llmProvider"]).strip().lower()
    if "llmModel" in updates and updates["llmModel"]:
        tenant.llm_model = str(updates["llmModel"]).strip()
    if "virtualPhoneNumber" in updates:
        tenant.virtual_phone_number = updates["virtualPhoneNumber"]
    if "telephonySetupType" in updates and updates["telephonySetupType"]:
        tenant.telephony_setup_type = str(updates["telephonySetupType"]).strip()[:40]
    if "forwardingNumber" in updates:
        tenant.forwarding_number = str(updates["forwardingNumber"] or "").strip()[:40]
    if "selectedCarrierId" in updates and updates["selectedCarrierId"]:
        tenant.selected_carrier_id = str(updates["selectedCarrierId"]).strip()[:64]
    if "isNumberVerified" in updates:
        tenant.is_number_verified = bool(updates["isNumberVerified"])

    if "operatingHours" in updates and isinstance(updates["operatingHours"], list):
        await db.execute(
            delete(CcOperatingHour).where(CcOperatingHour.tenant_id == tenant.id)
        )
        for h in updates["operatingHours"]:
            db.add(
                CcOperatingHour(
                    id=f"{tenant.id}_{h['day']}"[:64],
                    tenant_id=tenant.id,
                    day=h["day"],
                    open_time=h["openTime"],
                    close_time=h["closeTime"],
                    is_closed=bool(h.get("isClosed", False)),
                )
            )

    if "services" in updates and isinstance(updates["services"], list):
        await db.execute(delete(CcService).where(CcService.tenant_id == tenant.id))
        for s in updates["services"]:
            db.add(
                CcService(
                    id=f"{tenant.id}_{s['id']}"[:64],
                    tenant_id=tenant.id,
                    name=s["name"],
                    staff_member=s.get("staffMember"),
                    price=float(s.get("price", 0)),
                    duration_minutes=int(s.get("durationMinutes", 30)),
                    description=s.get("description", ""),
                )
            )

    if "departments" in updates and isinstance(updates["departments"], list):
        await db.execute(
            delete(CcDepartment).where(CcDepartment.tenant_id == tenant.id)
        )
        for d in updates["departments"]:
            raw_digit = str(d.get("keypadDigit") or "").strip()[:4]
            db.add(
                CcDepartment(
                    id=f"{tenant.id}_{d['id']}"[:64],
                    tenant_id=tenant.id,
                    name=d["name"],
                    phone_number=d["phoneNumber"],
                    description=d.get("description", ""),
                    keypad_digit=raw_digit or None,
                )
            )

    if "knowledgeFaqs" in updates and isinstance(updates["knowledgeFaqs"], list):
        await db.execute(
            delete(CcKnowledgeFaq).where(CcKnowledgeFaq.tenant_id == tenant.id)
        )
        for f in updates["knowledgeFaqs"]:
            db.add(
                CcKnowledgeFaq(
                    id=f"{tenant.id}_{f['id']}"[:64],
                    tenant_id=tenant.id,
                    category=f.get("category", "policy"),
                    question=f["question"],
                    answer=f["answer"],
                )
            )

    tenant_id = tenant.id
    await db.commit()
    db.expire_all()

    # Reload with fresh relations and push updated Brain to Vapi
    refreshed = await _find_tenant(db, agent_id=tenant_id)
    if not refreshed:
        raise HTTPException(status_code=404, detail="Agent not found after update")
    serialized = _serialize_tenant(refreshed)
    webhook_url = f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague"
    assistant_dto = build_vapi_assistant_dto(serialized, webhook_url)
    vapi_synced = await update_vapi_assistant(
        serialized["vapiAssistantId"], assistant_dto
    )

    return {"tenant": serialized, "vapiSynced": vapi_synced}


@router.post("/agents/{agent_id}/publish")
async def publish_agent_to_vapi(agent_id: str, db: AsyncSession = Depends(get_db)):
    """Recompiles prompt, operating hours, DTMF routing, and services, and publishes directly to Vapi."""
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")

    serialized = _serialize_tenant(tenant)
    webhook_url = f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague"
    assistant_dto = build_vapi_assistant_dto(serialized, webhook_url)
    target_vapi_id = serialized.get("vapiAssistantId") or tenant.id

    if not target_vapi_id or target_vapi_id.startswith("ag_demo_"):
        if settings.VAPI_PRIVATE_API_KEY:
            try:
                created = await create_vapi_assistant(assistant_dto)
                tenant.vapi_assistant_id = created["id"]
                target_vapi_id = created["id"]
                await db.commit()
                vapi_synced = True
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"Vapi creation failed: {exc}") from exc
        else:
            return {
                "published": True,
                "assistantId": target_vapi_id,
                "businessName": tenant.business_name,
                "timestamp": datetime.utcnow().isoformat(),
                "mode": "demo_sandbox",
                "message": f"Demo agent {tenant.business_name} recompiled and saved locally (VAPI_PRIVATE_API_KEY is not configured).",
            }
    else:
        vapi_synced = await update_vapi_assistant(target_vapi_id, assistant_dto)

    if not vapi_synced:
        raise HTTPException(
            status_code=502,
            detail=f"Vapi API rejected the update for assistant {target_vapi_id}. Please verify VAPI_PRIVATE_API_KEY in backend/.env.",
        )

    return {
        "published": True,
        "assistantId": target_vapi_id,
        "businessName": tenant.business_name,
        "timestamp": datetime.utcnow().isoformat(),
        "mode": "vapi_live",
        "message": f"Published {tenant.business_name} to Vapi successfully ({target_vapi_id}). Live calls are now using this published version.",
    }


@router.delete("/agents/{agent_id}")
async def delete_agent(agent_id: str, db: AsyncSession = Depends(get_db)):
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")

    if tenant.twilio_phone_sid:
        await twilio_telephony.release_twilio_number(tenant.twilio_phone_sid)

    if tenant.vapi_assistant_id:
        await delete_vapi_assistant(tenant.vapi_assistant_id)

    await db.delete(tenant)
    await db.commit()
    return {"deleted": True, "agentId": agent_id}


# ---------------------------------------------------------------------------
# 2. Vapi Server Webhook Receiver
# ---------------------------------------------------------------------------
@router.post("/webhooks/call-colleague")
async def vapi_webhook_receiver(
    request: Request,
    x_vapi_secret: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    # Secret is mandatory whenever one is configured (constant-time compare).
    if settings.VAPI_WEBHOOK_SECRET:
        if not x_vapi_secret or not secrets.compare_digest(
            x_vapi_secret, settings.VAPI_WEBHOOK_SECRET
        ):
            raise HTTPException(status_code=401, detail="Invalid webhook secret")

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

    if msg_type == "assistant-request":
        if tenant and not tenant.agent_active:
            return {
                "error": f"{tenant.business_name} AI receptionist is currently paused. Please leave a message after the tone."
            }
        return {"assistantId": (tenant.vapi_assistant_id if tenant else assistant_id)}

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
        call_id = call_obj.get("id") or f"call_{int(time.time() * 1000)}"
        existing = await db.execute(select(CcCallLog).where(CcCallLog.id == call_id))
        if not existing.scalar_one_or_none():
            duration_sec = max(1, round(float(message.get("durationSeconds") or 60)))
            mins, secs = divmod(duration_sec, 60)
            billed_mins = max(1, math.ceil(duration_sec / 60))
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
                if message.get("endedReason") == "customer-did-not-answer"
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
                    timestamp_label="Just now",
                    duration=f"{mins}m {secs}s",
                    duration_seconds=duration_sec,
                    billed_minutes=billed_mins,
                    estimated_cost_usd=est_cost,
                    status=call_status,
                    sentiment="urgent" if "urgent" in lower_sum else "positive",
                    summary=summary,
                    recording_url=message.get("recordingUrl") or artifact.get("recordingUrl"),
                    transcript=transcript,
                )
            )
            await db.commit()

        return {"received": True, "callId": call_id}

    return {"ok": True}


# ---------------------------------------------------------------------------
# 3. Call Logs, Appointments, OTP & Scoped Voice API Keys
# ---------------------------------------------------------------------------
def _compute_call_duration_seconds(vc: dict[str, Any]) -> int:
    if vc.get("durationSeconds") is not None:
        try:
            return max(0, round(float(vc["durationSeconds"])))
        except (TypeError, ValueError):
            pass
    started_raw = vc.get("startedAt")
    ended_raw = vc.get("endedAt")
    if started_raw and ended_raw:
        try:
            s_dt = datetime.fromisoformat(str(started_raw).replace("Z", "+00:00"))
            e_dt = datetime.fromisoformat(str(ended_raw).replace("Z", "+00:00"))
            return max(0, round((e_dt - s_dt).total_seconds()))
        except ValueError:
            pass
    return 60


async def _sync_vapi_calls_for_tenant(db: AsyncSession, tenant: CcTenant) -> None:
    """Pull completed calls from Vapi REST API and upsert missing rows into cc_call_logs."""
    assistant_id = tenant.vapi_assistant_id
    if (
        not assistant_id
        or assistant_id.startswith("ag_demo_")
        or assistant_id.startswith("usr_")
    ):
        return

    raw_calls = await fetch_vapi_calls(assistant_id, limit=15)
    if not raw_calls:
        return

    added = False
    for vc in raw_calls:
        if vc.get("status") != "ended" and not vc.get("endedAt"):
            continue
        call_id = vc.get("id")
        if not call_id:
            continue

        existing = await db.execute(
            select(CcCallLog.id).where(
                or_(CcCallLog.id == call_id, CcCallLog.vapi_call_id == call_id)
            )
        )
        if existing.scalar_one_or_none():
            continue

        duration_sec = max(1, _compute_call_duration_seconds(vc))
        mins, secs = divmod(duration_sec, 60)
        billed_mins = max(1, math.ceil(duration_sec / 60))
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
            if vc.get("endedReason") == "customer-did-not-answer"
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
                timestamp_label=ts_label[:80],
                duration=f"{mins}m {secs:02d}s",
                duration_seconds=duration_sec,
                billed_minutes=billed_mins,
                estimated_cost_usd=est_cost,
                status=call_status,
                sentiment="urgent" if "urgent" in lower_sum else "positive",
                summary=summary,
                recording_url=recording_url,
                transcript=transcript,
            )
        )
        added = True

    if added:
        await db.commit()


@router.get("/calls")
async def list_calls(
    tenantId: Optional[str] = Query(default=None), db: AsyncSession = Depends(get_db)
):
    target_tenant = None
    if tenantId:
        target_tenant = await _find_tenant(db, agent_id=tenantId)
    else:
        latest_res = await db.execute(
            select(CcTenant)
            .options(*_tenant_load_options())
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
    if tenantId:
        stmt = stmt.where(CcCallLog.tenant_id == tenantId)
    res = await db.execute(stmt)
    return {"calls": [_serialize_call(c) for c in res.scalars().all()]}


@router.post("/calls", status_code=status.HTTP_201_CREATED)
async def simulate_call(request: Request, db: AsyncSession = Depends(get_db)):
    body = await request.json() if await request.body() else {}
    tenant = await _find_tenant(db, agent_id=body.get("tenantId"))
    if not tenant:
        first_res = await db.execute(
            select(CcTenant).options(*_tenant_load_options()).limit(1)
        )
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


@router.get("/appointments")
async def list_appointments(
    tenantId: Optional[str] = Query(default=None), db: AsyncSession = Depends(get_db)
):
    stmt = select(CcAppointment).order_by(CcAppointment.created_at.desc())
    if tenantId:
        stmt = stmt.where(CcAppointment.tenant_id == tenantId)
    res = await db.execute(stmt)
    return {"appointments": [_serialize_appointment(a) for a in res.scalars().all()]}


class AppointmentPatchRequest(BaseModel):
    status: Optional[str] = None
    dateTime: Optional[str] = None


@router.patch("/appointments/{appointment_id}")
async def update_appointment(
    appointment_id: str, body: AppointmentPatchRequest, db: AsyncSession = Depends(get_db)
):
    res = await db.execute(select(CcAppointment).where(CcAppointment.id == appointment_id))
    apt = res.scalar_one_or_none()
    if not apt:
        raise HTTPException(status_code=404, detail="Appointment not found")

    if body.status is not None:
        apt.status = body.status
    if body.dateTime is not None:
        apt.date_time = body.dateTime
        apt.status = "rescheduled"

    await db.commit()
    return {"appointment": _serialize_appointment(apt)}


@router.post("/appointments/{appointment_id}")
async def send_appointment_reminder(
    appointment_id: str, db: AsyncSession = Depends(get_db)
):
    res = await db.execute(select(CcAppointment).where(CcAppointment.id == appointment_id))
    apt = res.scalar_one_or_none()
    if not apt:
        raise HTTPException(status_code=404, detail="Appointment not found")

    delivery_mode = "simulated"
    if settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN and settings.TWILIO_PHONE_NUMBER:
        async with httpx.AsyncClient(timeout=15.0) as client:
            twilio_res = await client.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{settings.TWILIO_ACCOUNT_SID}/Messages.json",
                auth=(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN),
                data={
                    "To": apt.client_phone,
                    "From": settings.TWILIO_PHONE_NUMBER,
                    "Body": f"Reminder: Your {apt.service_name} with {apt.staff_member} is confirmed for {apt.date_time}.",
                },
            )
            if twilio_res.status_code < 400:
                delivery_mode = "twilio"

    return {"sent": True, "deliveryMode": delivery_mode, "recipient": apt.client_phone}


@router.get("/telephony/numbers/search")
async def search_telephony_numbers(
    country: str = Query(default="US"),
    areaCode: Optional[str] = Query(default=None),
    numberType: str = Query(default="local"),
):
    return await twilio_telephony.search_available_numbers(
        country=country, area_code=areaCode, number_type=numberType
    )


class PurchaseNumberRequest(BaseModel):
    agentId: str
    phoneNumber: str
    country: str = "US"


@router.post("/telephony/numbers/purchase")
async def purchase_telephony_number(
    body: PurchaseNumberRequest, db: AsyncSession = Depends(get_db)
):
    tenant = await _find_tenant(db, agent_id=body.agentId)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")

    try:
        purchased = await twilio_telephony.purchase_twilio_number(
            body.phoneNumber, body.country, tenant.business_name
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    phone_data = await bind_vapi_phone_number(
        tenant.vapi_assistant_id or tenant.id,
        tenant.business_name,
        phone_number=(purchased["phoneNumber"] if purchased["mode"] == "twilio" else None),
    )

    tenant.virtual_phone_number = (
        purchased["phoneNumber"]
        if purchased["mode"] == "twilio"
        else (phone_data.get("number") if phone_data and phone_data.get("number") else purchased["phoneNumber"])
    )
    tenant.twilio_phone_sid = purchased.get("sid")
    tenant.vapi_phone_number_id = phone_data.get("id") if phone_data else tenant.vapi_phone_number_id
    tenant.phone_country = body.country.upper()
    await db.commit()

    return {
        "purchased": True,
        "mode": purchased["mode"],
        "phoneNumber": tenant.virtual_phone_number,
        "twilioPhoneSid": tenant.twilio_phone_sid,
        "vapiPhoneNumberId": tenant.vapi_phone_number_id,
    }


OTP_RATE_LIMIT_MAX_PER_HOUR = 5
OTP_RATE_LIMIT_WINDOW_SECONDS = 3600
DEV_OTP_TTL_SECONDS = 600
FORWARDING_VERIFY_WINDOW_SECONDS = 120

_otp_send_hits: dict[str, list[float]] = defaultdict(list)
_dev_otp_store: dict[str, dict[str, Any]] = {}
_forwarding_checks: dict[str, dict[str, Any]] = {}


def _check_and_record_otp_send_limit(phone_e164: str) -> tuple[bool, int]:
    now = time.time()
    cutoff = now - OTP_RATE_LIMIT_WINDOW_SECONDS
    hits = [ts for ts in _otp_send_hits.get(phone_e164, []) if ts > cutoff]
    if len(hits) >= OTP_RATE_LIMIT_MAX_PER_HOUR:
        _otp_send_hits[phone_e164] = hits
        retry_after = max(1, int(OTP_RATE_LIMIT_WINDOW_SECONDS - (now - hits[0])))
        return False, retry_after
    hits.append(now)
    _otp_send_hits[phone_e164] = hits
    return True, 0


class OtpRequest(BaseModel):
    action: str
    phoneNumber: str
    code: Optional[str] = None
    channel: str = "sms"
    agentId: Optional[str] = None
    timezone: Optional[str] = None


@router.post("/telephony/otp")
async def telephony_otp(body: OtpRequest, db: AsyncSession = Depends(get_db)):
    if not body.phoneNumber.strip():
        raise HTTPException(status_code=400, detail="phoneNumber is required")

    phone_e164 = normalize_e164(body.phoneNumber, body.timezone)
    if not phone_e164:
        raise HTTPException(
            status_code=400,
            detail="Enter a valid phone number with country code (e.g., +94771234567 or +14158901234).",
        )

    channel = "call" if (body.channel or "").lower() == "call" else "sms"

    if body.action == "send":
        allowed, retry_after = _check_and_record_otp_send_limit(phone_e164)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many verification codes sent to this number. Please wait before trying again.",
                headers={"Retry-After": str(retry_after)},
            )

        if twilio_telephony.is_twilio_configured():
            try:
                return await twilio_telephony.send_twilio_verify_otp(phone_e164, channel)
            except RuntimeError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

        dev_code = f"{secrets.randbelow(900000) + 100000}"
        _dev_otp_store[phone_e164] = {
            "code": dev_code,
            "expires_at": time.time() + DEV_OTP_TTL_SECONDS,
            "attempts": 0,
        }
        return {
            "sent": True,
            "mode": "dev",
            "channel": channel,
            "to": phone_e164,
            "demoCode": dev_code,
        }

    if body.action == "verify":
        code_clean = (body.code or "").strip()
        if len(code_clean) < 4:
            raise HTTPException(
                status_code=400, detail="Enter the verification code sent to your phone."
            )

        if twilio_telephony.is_twilio_configured():
            try:
                check = await twilio_telephony.check_twilio_verify_otp(
                    phone_e164, code_clean
                )
            except RuntimeError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            verified = bool(check.get("verified"))
            mode = "twilio"
        else:
            entry = _dev_otp_store.get(phone_e164)
            verified = False
            mode = "dev"
            if entry and time.time() <= entry["expires_at"] and entry["attempts"] < 5:
                entry["attempts"] += 1
                if secrets.compare_digest(entry["code"], code_clean):
                    verified = True
                    _dev_otp_store.pop(phone_e164, None)

        if verified and body.agentId:
            tenant = await _find_tenant(db, agent_id=body.agentId)
            if tenant:
                tenant.is_number_verified = True
                tenant.forwarding_number = phone_e164
                await db.commit()

        return {"verified": verified, "mode": mode, "phoneNumber": phone_e164}

    raise HTTPException(status_code=400, detail="action must be 'send' or 'verify'")


class ForwardingVerifyStartRequest(BaseModel):
    forwardingNumber: Optional[str] = None
    selectedCarrierId: Optional[str] = None


@router.post("/agents/{agent_id}/forwarding/verify/start")
async def start_forwarding_verification(
    agent_id: str,
    body: ForwardingVerifyStartRequest,
    db: AsyncSession = Depends(get_db),
):
    """Starts a 2-minute live forwarding detection session for the tenant's assigned AI number."""
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")

    dirty = False
    if body.forwardingNumber is not None and body.forwardingNumber.strip():
        tenant.forwarding_number = body.forwardingNumber.strip()[:40]
        dirty = True
    if body.selectedCarrierId is not None and body.selectedCarrierId.strip():
        tenant.selected_carrier_id = body.selectedCarrierId.strip()[:64]
        dirty = True
    if dirty:
        await db.commit()

    calls_res = await db.execute(
        select(CcCallLog.id).where(CcCallLog.tenant_id == tenant.id)
    )
    baseline_ids = {row[0] for row in calls_res.all()}

    started_at = datetime.now(timezone.utc)
    _forwarding_checks[tenant.id] = {
        "started_at": started_at,
        "expires_at": started_at + timedelta(seconds=FORWARDING_VERIFY_WINDOW_SECONDS),
        "baseline_ids": baseline_ids,
        "verified": False,
        "result": None,
    }
    return {
        "started": True,
        "agentId": tenant.id,
        "virtualPhoneNumber": tenant.virtual_phone_number or "",
        "forwardingNumber": tenant.forwarding_number or "",
        "expiresInSeconds": FORWARDING_VERIFY_WINDOW_SECONDS,
        "startedAt": started_at.isoformat(),
    }


@router.get("/agents/{agent_id}/forwarding/verify/status")
async def check_forwarding_verification_status(
    agent_id: str, db: AsyncSession = Depends(get_db)
):
    """Polls Twilio inbound call logs & Vapi call sync to confirm a test forwarded call arrived."""
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")

    session = _forwarding_checks.get(tenant.id)
    if not session:
        return {
            "verified": bool(tenant.is_number_verified),
            "status": "verified" if tenant.is_number_verified else "idle",
            "remainingSeconds": 0,
        }
    if session.get("verified") and session.get("result"):
        return session["result"]

    now = datetime.now(timezone.utc)
    remaining = max(0, int((session["expires_at"] - now).total_seconds()))

    tw_call = await twilio_telephony.find_recent_inbound_twilio_call(
        tenant.virtual_phone_number or "", session["started_at"]
    )
    if tw_call:
        tenant.is_number_verified = True
        await db.commit()
        result = {
            "verified": True,
            "status": "verified",
            "source": "twilio",
            "callerPhone": tw_call["callerPhone"],
            "callStatus": tw_call["status"],
            "detectedAt": tw_call["detectedAt"],
            "remainingSeconds": remaining,
            "message": "Live call forwarding verified via Twilio! Your forwarded call reached your AI receptionist.",
        }
        session["verified"] = True
        session["result"] = result
        return result

    try:
        await _sync_vapi_calls_for_tenant(db, tenant)
    except Exception:
        pass

    logs_res = await db.execute(
        select(CcCallLog)
        .where(CcCallLog.tenant_id == tenant.id)
        .order_by(CcCallLog.created_at.desc())
        .limit(10)
    )
    for call in logs_res.scalars().all():
        if (
            call.id not in session["baseline_ids"]
            and call.caller_phone != "WebRTC Browser Call"
        ):
            tenant.is_number_verified = True
            await db.commit()
            result = {
                "verified": True,
                "status": "verified",
                "source": "vapi",
                "callerPhone": call.caller_phone,
                "callStatus": call.status,
                "detectedAt": now.isoformat(),
                "remainingSeconds": remaining,
                "message": "Live call forwarding verified via Vapi! Your forwarded call reached your AI receptionist.",
            }
            session["verified"] = True
            session["result"] = result
            return result

    if remaining == 0:
        return {
            "verified": False,
            "status": "expired",
            "remainingSeconds": 0,
            "message": "No forwarded call was detected within 2 minutes. Confirm your carrier star code was dialed and try again.",
        }

    return {
        "verified": False,
        "status": "listening",
        "remainingSeconds": remaining,
        "message": f"Listening for a forwarded inbound call on {tenant.virtual_phone_number or 'your AI line'}...",
    }


@router.get("/voice/keys")
async def list_voice_keys(
    tenantId: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(CcVoiceApiKey).order_by(CcVoiceApiKey.created_at.desc())
    if tenantId:
        stmt = stmt.where(CcVoiceApiKey.tenant_id == tenantId)
    res = await db.execute(stmt)
    keys = [
        {
            "id": k.id,
            "tenantId": k.tenant_id,
            "name": k.name,
            "agentName": k.agent_name,
            "keyPrefix": k.key_prefix,
            "keySecret": "API KEY 1"
            if k.id == "cc-key-1"
            else "API KEY 2"
            if k.id == "cc-key-2"
            else k.masked_secret,
            "maskedSecret": k.masked_secret,
            "scopes": k.scopes,
            "webhookUrl": k.webhook_url,
            "created": k.created_label,
        }
        for k in res.scalars().all()
    ]
    return {"keys": keys}


@router.post("/voice/keys", status_code=status.HTTP_201_CREATED)
async def mint_voice_key(request: Request, db: AsyncSession = Depends(get_db)):
    body = await request.json() if await request.body() else {}
    requested_tid = (body.get("tenantId") or "").strip() or None
    target_tenant = await _find_tenant(db, agent_id=requested_tid) if requested_tid else None
    if not target_tenant:
        res = await db.execute(
            select(CcTenant).order_by(CcTenant.created_at.desc()).limit(1)
        )
        target_tenant = res.scalar_one_or_none()
    tenant_id = requested_tid or (target_tenant.id if target_tenant else "usr_demo_01")

    raw_secret = f"cc_live_{secrets.token_hex(20)}"
    key_prefix = raw_secret[:14]
    key_hash = hashlib.sha256(raw_secret.encode("utf-8")).hexdigest()
    now_ms = int(time.time() * 1000)

    entry = CcVoiceApiKey(
        id=f"cc-key-{now_ms}",
        tenant_id=tenant_id,
        name=(body.get("name") or "").strip() or f"CallColleague Voice Key #{now_ms % 1000}",
        agent_name=body.get("agentName")
        or (target_tenant.business_name if target_tenant else "CallColleague Agent"),
        key_prefix=key_prefix,
        key_hash=key_hash,
        masked_secret=f"{key_prefix}••••••••••",
        scopes=body.get("scopes")
        or ["voice:vapi-assistant", "voice:outbound-call", "voice:inbound-sip"],
        webhook_url=f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague",
        created_label="Just now",
    )
    db.add(entry)
    await db.commit()

    return {
        "key": {
            "id": entry.id,
            "tenantId": entry.tenant_id,
            "name": entry.name,
            "agentName": entry.agent_name,
            "keyPrefix": entry.key_prefix,
            "keySecret": raw_secret,
            "maskedSecret": entry.masked_secret,
            "scopes": entry.scopes,
            "webhookUrl": entry.webhook_url,
            "created": entry.created_label,
        },
        "plainSecret": raw_secret,
    }


@router.delete("/voice/keys")
async def revoke_voice_key(id: str = Query(...), db: AsyncSession = Depends(get_db)):
    await db.execute(delete(CcVoiceApiKey).where(CcVoiceApiKey.id == id))
    await db.commit()
    return {"revoked": True, "id": id}


# ---------------------------------------------------------------------------
# External Developer REST APIs (Authenticated via Scoped Voice API Keys)
# ---------------------------------------------------------------------------
def _extract_bearer_api_key(
    authorization: Optional[str], x_api_key: Optional[str]
) -> Optional[str]:
    if authorization:
        parts = authorization.strip().split(None, 1)
        if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
            return parts[1].strip()
    if x_api_key and x_api_key.strip():
        return x_api_key.strip()
    return None


def _has_required_scope(
    scopes: list[str], required_scopes: Optional[tuple[str, ...]]
) -> bool:
    if not required_scopes:
        return True
    if "*" in scopes:
        return True
    return any(req in scopes for req in required_scopes)


async def _authenticate_voice_api_key(
    db: AsyncSession,
    authorization: Optional[str],
    x_api_key: Optional[str],
    required_scopes: Optional[tuple[str, ...]] = None,
) -> tuple[CcVoiceApiKey, CcTenant]:
    raw_token = _extract_bearer_api_key(authorization, x_api_key)
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Voice API key. Pass Authorization: Bearer cc_live_... or X-API-Key header.",
        )

    key_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    res = await db.execute(
        select(CcVoiceApiKey).where(CcVoiceApiKey.key_hash == key_hash)
    )
    api_key = res.scalar_one_or_none()
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or revoked Voice API key.",
        )

    scopes = [str(s) for s in (api_key.scopes or [])]
    if not _has_required_scope(scopes, required_scopes):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Voice API key lacks required scope: {' or '.join(required_scopes or ())}.",
        )

    tenant = await _find_tenant(db, agent_id=api_key.tenant_id)
    if not tenant:
        raise HTTPException(
            status_code=404, detail="Associated agent workspace not found."
        )
    return api_key, tenant


@router.get("/voice/v1/agent")
async def developer_get_agent(
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Returns the authenticated workspace's AI receptionist configuration."""
    api_key, tenant = await _authenticate_voice_api_key(
        db, authorization, x_api_key
    )
    return {
        "authenticated": True,
        "key": {
            "id": api_key.id,
            "name": api_key.name,
            "prefix": api_key.key_prefix,
            "scopes": api_key.scopes,
        },
        "agent": _serialize_tenant(tenant),
    }


@router.get("/voice/v1/calls")
async def developer_list_calls(
    limit: int = Query(default=25, ge=1, le=100),
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Lists call logs & transcripts scoped strictly to the API key's tenant."""
    _, tenant = await _authenticate_voice_api_key(
        db, authorization, x_api_key
    )
    res = await db.execute(
        select(CcCallLog)
        .where(CcCallLog.tenant_id == tenant.id)
        .order_by(CcCallLog.created_at.desc())
        .limit(limit)
    )
    calls = [_serialize_call(c) for c in res.scalars().all()]
    return {"tenantId": tenant.id, "count": len(calls), "calls": calls}


@router.get("/voice/v1/appointments")
async def developer_list_appointments(
    limit: int = Query(default=25, ge=1, le=100),
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Lists AI-booked appointments scoped strictly to the API key's tenant."""
    _, tenant = await _authenticate_voice_api_key(
        db, authorization, x_api_key
    )
    res = await db.execute(
        select(CcAppointment)
        .where(CcAppointment.tenant_id == tenant.id)
        .order_by(CcAppointment.created_at.desc())
        .limit(limit)
    )
    appts = [_serialize_appointment(a) for a in res.scalars().all()]
    return {"tenantId": tenant.id, "count": len(appts), "appointments": appts}


class OutboundCallDispatchRequest(BaseModel):
    customerPhone: str
    customerName: Optional[str] = None
    firstMessage: Optional[str] = None
    dryRun: bool = False


@router.post("/voice/v1/calls/dispatch")
async def developer_dispatch_call(
    body: OutboundCallDispatchRequest,
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Triggers an outbound AI voice call (or validated dry-run) via a scoped Voice API key."""
    _, tenant = await _authenticate_voice_api_key(
        db,
        authorization,
        x_api_key,
        required_scopes=("voice:outbound-call", "voice:vapi-assistant"),
    )

    if not tenant.agent_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Agent is currently paused in the Admin Portal.",
        )

    target_e164 = normalize_e164(body.customerPhone, tenant.timezone)
    if not target_e164:
        raise HTTPException(
            status_code=400,
            detail="Enter a valid customerPhone in E.164 format (e.g., +14158901234).",
        )

    if tenant.telephony_setup_type != "sip_pbx_trunk":
        ai_prefix = _resolve_country_dial_prefix(
            tenant.phone_country, tenant.virtual_phone_number
        )
        if _is_cross_country_transfer(target_e164, ai_prefix):
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Cross-country outbound call to {target_e164} is blocked on managed "
                    f"{ai_prefix} lines to prevent international toll overages."
                ),
            )

    if body.dryRun:
        return {
            "dispatched": False,
            "mode": "dry_run",
            "validated": True,
            "tenantId": tenant.id,
            "businessName": tenant.business_name,
            "customerNumber": target_e164,
            "message": "Dry-run validated! Set dryRun=false to place a live outbound call.",
        }

    try:
        return await dispatch_vapi_outbound_call(
            assistant_id=tenant.vapi_assistant_id or tenant.id,
            phone_number_id=tenant.vapi_phone_number_id,
            customer_number=target_e164,
            customer_name=body.customerName,
            first_message_override=body.firstMessage,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Google Calendar OAuth (per-tenant)
# ---------------------------------------------------------------------------
@router.get("/integrations/google/connect")
async def google_calendar_connect(agentId: str, db: AsyncSession = Depends(get_db)):
    if not google_calendar.is_configured():
        raise HTTPException(
            status_code=503,
            detail="Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env.",
        )
    tenant = await _find_tenant(db, agent_id=agentId)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")
    return {"authUrl": google_calendar.build_auth_url(tenant.id)}


@router.get("/integrations/google/callback")
async def google_calendar_callback(
    code: Optional[str] = None,
    state: Optional[str] = None,
    error: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    from fastapi.responses import RedirectResponse

    back = settings.FRONTEND_URL.rstrip("/")
    if error or not code or not state:
        return RedirectResponse(f"{back}/console?gcal=error")

    tenant = await _find_tenant(db, agent_id=state)
    if not tenant:
        return RedirectResponse(f"{back}/console?gcal=error")
    try:
        tokens = await google_calendar.exchange_code(code)
        refresh = tokens.get("refresh_token")
        if not refresh:
            return RedirectResponse(f"{back}/console?gcal=error")
        email = await google_calendar.fetch_account_email(tokens["access_token"])
        await google_calendar.save_integration(db, tenant.id, refresh, email)
        tenant.google_calendar_connected = True
        tenant.calendar_email = email or ""
        await db.commit()
    except Exception:
        return RedirectResponse(f"{back}/console?gcal=error")
    return RedirectResponse(f"{back}/console?gcal=connected&agentId={tenant.id}")


@router.delete("/integrations/google/{agent_id}")
async def google_calendar_disconnect(agent_id: str, db: AsyncSession = Depends(get_db)):
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")
    integ = await google_calendar.get_integration(db, tenant.id)
    if integ:
        await db.delete(integ)
    tenant.google_calendar_connected = False
    tenant.calendar_email = ""
    await db.commit()
    return {"disconnected": True}


# ---------------------------------------------------------------------------
# 4. Server-Side Customer-Wise Usage & Minute Recharge Ledger
# ---------------------------------------------------------------------------
def _parse_duration_seconds_from_label(raw: Optional[str]) -> int:
    if not raw:
        return 60
    trimmed = raw.strip().lower()
    colon_match = re.match(r"^(\d+):(\d{1,2})$", trimmed)
    if colon_match:
        return int(colon_match.group(1)) * 60 + int(colon_match.group(2))
    min_match = re.search(r"(\d+)\s*m", trimmed)
    sec_match = re.search(r"(\d+)\s*s", trimmed)
    if min_match or sec_match:
        mins = int(min_match.group(1)) if min_match else 0
        secs = int(sec_match.group(1)) if sec_match else 0
        return max(1, mins * 60 + secs)
    return 60


def _resolve_month_bounds(
    month: Optional[str],
) -> tuple[str, Optional[datetime], Optional[datetime]]:
    raw = (month or "").strip().lower()
    if raw == "all":
        return "all", None, None

    now = datetime.utcnow()
    year, mon = now.year, now.month
    if raw and re.match(r"^\d{4}-\d{2}$", raw):
        y_str, m_str = raw.split("-")
        y_val, m_val = int(y_str), int(m_str)
        if 1 <= m_val <= 12:
            year, mon = y_val, m_val

    start = datetime(year, mon, 1, 0, 0, 0)
    end = datetime(year + 1, 1, 1, 0, 0, 0) if mon == 12 else datetime(year, mon + 1, 1, 0, 0, 0)
    return f"{year:04d}-{mon:02d}", start, end


def _build_available_months() -> list[str]:
    now = datetime.utcnow()
    year, mon = now.year, now.month
    months: list[str] = []
    for _ in range(6):
        months.append(f"{year:04d}-{mon:02d}")
        mon -= 1
        if mon == 0:
            mon = 12
            year -= 1
    return months


def _compute_tenant_usage(
    tenant: CcTenant,
    calls: list[CcCallLog],
    appointments: list[CcAppointment],
    month_label: str,
) -> dict[str, Any]:
    tier = (tenant.plan_tier or "growth").lower()
    cfg = PLAN_USAGE_CONFIG.get(tier, PLAN_USAGE_CONFIG["growth"])

    total_calls = len(calls)
    booked_calls = sum(1 for c in calls if c.status == "booked")
    transferred_calls = sum(1 for c in calls if c.status == "transferred")
    missed_calls = sum(1 for c in calls if c.status == "missed")
    conversion_rate = round((booked_calls / total_calls) * 100) if total_calls > 0 else 0

    total_talk_seconds = 0
    billed_minutes = 0
    wholesale_cost = 0.0

    for c in calls:
        sec_col = int(getattr(c, "duration_seconds", 0) or 0)
        if sec_col == 60 and c.duration and c.duration != "1m 00s":
            call_secs = _parse_duration_seconds_from_label(c.duration)
        else:
            call_secs = sec_col if sec_col > 0 else _parse_duration_seconds_from_label(c.duration)
        total_talk_seconds += call_secs

        mins_col = int(getattr(c, "billed_minutes", 0) or 0)
        if sec_col == 60 and c.duration and c.duration != "1m 00s":
            call_billed = max(1, math.ceil(call_secs / 60))
        else:
            call_billed = mins_col if mins_col > 0 else max(1, math.ceil(call_secs / 60))
        billed_minutes += call_billed

        cost_col = float(getattr(c, "estimated_cost_usd", 0) or 0)
        wholesale_cost += cost_col if cost_col > 0 else (call_billed * WHOLESALE_VOICE_COST_PER_MIN)

    plan_limit = int(cfg["limitMinutes"])
    recharge_balance = max(0, int(getattr(tenant, "recharge_minutes_balance", 0) or 0))
    effective_limit = max(1, plan_limit + recharge_balance)
    remaining = max(0, effective_limit - billed_minutes)
    overage_mins = max(0, billed_minutes - effective_limit)
    overage_rate = float(cfg["overageRate"])
    overage_cost = round(overage_mins * overage_rate, 2)
    usage_pct = round(min(100.0, (billed_minutes / effective_limit) * 100.0), 1)
    alert_level = "exceeded" if overage_mins > 0 else "warning" if usage_pct >= 80 else "ok"

    captured_booking_value = round(
        sum(float(a.price or 0) for a in appointments if a.status != "cancelled"),
        2,
    )
    monthly_price = float(cfg["monthlyPrice"])
    estimated_revenue = round(monthly_price + overage_cost, 2)
    wholesale_cost = round(wholesale_cost, 2)
    estimated_margin = round(estimated_revenue - wholesale_cost, 2)

    return {
        "tenantId": tenant.id,
        "businessName": tenant.business_name,
        "industry": tenant.industry,
        "customIndustry": getattr(tenant, "custom_industry", None) or "",
        "email": tenant.email,
        "virtualPhoneNumber": tenant.virtual_phone_number or "+1 (888) 412-9940",
        "agentActive": bool(tenant.agent_active),
        "planTier": tier if tier in PLAN_USAGE_CONFIG else "growth",
        "planLabel": cfg["label"],
        "monthlyPrice": monthly_price,
        "annualMonthlyPrice": float(cfg["annualMonthlyPrice"]),
        "month": month_label,
        "totalCalls": total_calls,
        "bookedCalls": booked_calls,
        "transferredCalls": transferred_calls,
        "missedCalls": missed_calls,
        "conversionRate": conversion_rate,
        "totalTalkSeconds": total_talk_seconds,
        "exactTalkMinutes": round(total_talk_seconds / 60.0, 1),
        "billedMinutes": billed_minutes,
        "planLimitMinutes": plan_limit,
        "rechargeMinutesBalance": recharge_balance,
        "effectiveLimitMinutes": effective_limit,
        "remainingMinutes": remaining,
        "overageMinutes": overage_mins,
        "overageRate": overage_rate,
        "overageCostUsd": overage_cost,
        "usagePct": usage_pct,
        "alertLevel": alert_level,
        "capturedBookingValueUsd": captured_booking_value,
        "estimatedRevenueUsd": estimated_revenue,
        "estimatedWholesaleCostUsd": wholesale_cost,
        "estimatedMarginUsd": estimated_margin,
    }


def _serialize_recharge(r: CcMinuteRecharge) -> dict[str, Any]:
    return {
        "id": r.id,
        "tenantId": r.tenant_id,
        "packId": r.pack_id,
        "packName": r.pack_name,
        "minutes": int(r.minutes),
        "priceUsd": float(r.price_usd or 0),
        "expiresAt": r.expires_at.isoformat() if r.expires_at else "",
        "createdAt": r.created_at.isoformat() if r.created_at else "",
    }


@router.get("/usage/summary")
async def get_platform_usage_summary(
    month: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Returns server-side customer-wise voice usage & billing metrics across all tenants."""
    month_label, start_dt, end_dt = _resolve_month_bounds(month)

    tenants_res = await db.execute(
        select(CcTenant).order_by(CcTenant.created_at.desc())
    )
    tenants = tenants_res.scalars().all()

    calls_stmt = select(CcCallLog)
    appts_stmt = select(CcAppointment)
    if start_dt and end_dt:
        calls_stmt = calls_stmt.where(
            CcCallLog.created_at >= start_dt, CcCallLog.created_at < end_dt
        )
        appts_stmt = appts_stmt.where(
            CcAppointment.created_at >= start_dt, CcAppointment.created_at < end_dt
        )

    calls_by_tenant: dict[str, list[CcCallLog]] = defaultdict(list)
    for c in (await db.execute(calls_stmt)).scalars().all():
        calls_by_tenant[c.tenant_id].append(c)

    appts_by_tenant: dict[str, list[CcAppointment]] = defaultdict(list)
    for a in (await db.execute(appts_stmt)).scalars().all():
        appts_by_tenant[a.tenant_id].append(a)

    customers = [
        _compute_tenant_usage(
            t,
            calls_by_tenant.get(t.id, []),
            appts_by_tenant.get(t.id, []),
            month_label,
        )
        for t in tenants
    ]
    customers.sort(key=lambda item: (item["billedMinutes"], item["totalCalls"]), reverse=True)

    totals = {
        "totalCustomers": len(customers),
        "activeCustomers": sum(1 for c in customers if c["agentActive"]),
        "totalCalls": sum(c["totalCalls"] for c in customers),
        "totalBookedCalls": sum(c["bookedCalls"] for c in customers),
        "totalBilledMinutes": sum(c["billedMinutes"] for c in customers),
        "totalOverageMinutes": sum(c["overageMinutes"] for c in customers),
        "totalOverageCostUsd": round(sum(c["overageCostUsd"] for c in customers), 2),
        "totalPlanMrrUsd": round(sum(c["monthlyPrice"] for c in customers), 2),
        "totalEstimatedRevenueUsd": round(
            sum(c["estimatedRevenueUsd"] for c in customers), 2
        ),
        "totalEstimatedWholesaleCostUsd": round(
            sum(c["estimatedWholesaleCostUsd"] for c in customers), 2
        ),
        "totalEstimatedMarginUsd": round(
            sum(c["estimatedMarginUsd"] for c in customers), 2
        ),
        "customersAtOrOverWarning": sum(
            1 for c in customers if c["alertLevel"] in ("warning", "exceeded")
        ),
    }

    return {
        "month": month_label,
        "availableMonths": _build_available_months(),
        "totals": totals,
        "customers": customers,
    }


@router.get("/agents/{agent_id}/usage")
async def get_agent_usage(
    agent_id: str,
    month: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Returns monthly usage breakdown and persisted minute recharge history for one tenant."""
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")

    month_label, start_dt, end_dt = _resolve_month_bounds(month)
    calls_stmt = select(CcCallLog).where(CcCallLog.tenant_id == tenant.id)
    appts_stmt = select(CcAppointment).where(CcAppointment.tenant_id == tenant.id)
    if start_dt and end_dt:
        calls_stmt = calls_stmt.where(
            CcCallLog.created_at >= start_dt, CcCallLog.created_at < end_dt
        )
        appts_stmt = appts_stmt.where(
            CcAppointment.created_at >= start_dt, CcAppointment.created_at < end_dt
        )

    calls = (await db.execute(calls_stmt)).scalars().all()
    appts = (await db.execute(appts_stmt)).scalars().all()
    recharges_res = await db.execute(
        select(CcMinuteRecharge)
        .where(CcMinuteRecharge.tenant_id == tenant.id)
        .order_by(CcMinuteRecharge.created_at.desc())
        .limit(20)
    )

    return {
        "usage": _compute_tenant_usage(tenant, calls, appts, month_label),
        "availableMonths": _build_available_months(),
        "recharges": [_serialize_recharge(r) for r in recharges_res.scalars().all()],
    }


class MinuteRechargeRequest(BaseModel):
    packId: str = "pack_100"
    customMinutes: Optional[int] = None
    customPriceUsd: Optional[float] = None
    customPackName: Optional[str] = None


@router.post("/agents/{agent_id}/usage/recharge", status_code=status.HTTP_201_CREATED)
async def recharge_agent_minutes(
    agent_id: str,
    body: MinuteRechargeRequest,
    db: AsyncSession = Depends(get_db),
):
    """Credits prepaid voice minutes to a tenant's persistent PostgreSQL ledger."""
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")

    if body.packId == "custom":
        if not body.customMinutes or body.customMinutes <= 0:
            raise HTTPException(
                status_code=400, detail="customMinutes must be greater than zero."
            )
        minutes = int(body.customMinutes)
        price_usd = float(body.customPriceUsd or 0)
        pack_name = (body.customPackName or "Custom Minute Top-Up").strip()[:120]
    else:
        pack = RECHARGE_PACK_CATALOG.get(body.packId)
        if not pack:
            raise HTTPException(status_code=400, detail="Unknown recharge packId.")
        minutes = int(pack["minutes"])
        price_usd = float(pack["price"])
        pack_name = str(pack["name"])

    now_utc = datetime.utcnow()
    entry = CcMinuteRecharge(
        id=f"rcg_{int(time.time() * 1000)}_{secrets.token_hex(3)}",
        tenant_id=tenant.id,
        pack_id=body.packId[:40],
        pack_name=pack_name,
        minutes=minutes,
        price_usd=price_usd,
        expires_at=now_utc + timedelta(days=90),
        created_at=now_utc,
    )
    tenant.recharge_minutes_balance = max(
        0, int(getattr(tenant, "recharge_minutes_balance", 0) or 0)
    ) + minutes
    db.add(entry)
    await db.commit()

    return {
        "recharged": True,
        "rechargeMinutesBalance": tenant.recharge_minutes_balance,
        "recharge": _serialize_recharge(entry),
    }
