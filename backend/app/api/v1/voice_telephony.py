from collections import defaultdict
from datetime import datetime, timedelta, timezone
import logging
import secrets
import time
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.services.voice_limits import consume
from app.services.voice_provision import operation, purchase
from app.services.voice_access import active_tier, require_phone, require_voice
from app.core.database import get_db
from app.core.security import get_current_active_user, get_optional_active_user
from app.models.user import User
from app.models.call_colleague import CcCallLog
from app.services import twilio_telephony
from app.services.vapi_service import bind_vapi_phone_number, normalize_e164
from app.api.v1.voice_common import _get_client_ip, _get_webhook_url, _is_admin, _require_tenant_access
from app.api.v1.voice_calls import _sync_vapi_calls_for_tenant

router = APIRouter(tags=["CallColleague.ai"])
logger = logging.getLogger("call_colleague.telephony")


@router.get("/telephony/numbers/search")
async def search_telephony_numbers(
    country: str = Query(default="US"),
    areaCode: Optional[str] = Query(default=None),
    numberType: str = Query(default="local"),
):
    require_phone()
    return await twilio_telephony.search_available_numbers(
        country=country, area_code=areaCode, number_type=numberType
    )


class PurchaseNumberRequest(BaseModel):
    agentId: str
    phoneNumber: str
    country: str = "US"


@router.post("/telephony/numbers/purchase")
async def purchase_telephony_number(
    body: PurchaseNumberRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    tenant = await _require_tenant_access(db, body.agentId, user)

    require_voice()
    require_phone()
    if not _is_admin(user):
        await active_tier(db, tenant.user_id)
    if tenant.twilio_phone_sid:
        raise HTTPException(409, "A purchased number is already attached")
    op = await operation(db, tenant.user_id, {"agent": tenant.id, "number": body.phoneNumber})
    op.assistant_id = tenant.vapi_assistant_id or tenant.id
    purchased = await purchase(db, op, body.phoneNumber, body.country, tenant.business_name)
    phone_data = await bind_vapi_phone_number(
        tenant.vapi_assistant_id or tenant.id,
        tenant.business_name,
        phone_number=(purchased["phoneNumber"] if purchased["mode"] == "twilio" else None),
        server_url=_get_webhook_url(),
    )

    if purchased["mode"] == "twilio" and not (phone_data and phone_data.get("id")):
        raise HTTPException(502, "Number purchased. Retry this number to finish connecting it.")
    op.stage = "complete"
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


OTP_IP_RATE_LIMIT_MAX_PER_HOUR = 15


OTP_RATE_LIMIT_WINDOW_SECONDS = 3600


DEV_OTP_TTL_SECONDS = 600


FORWARDING_VERIFY_WINDOW_SECONDS = 120


_otp_send_hits: dict[str, list[float]] = defaultdict(list)


_otp_ip_hits: dict[str, list[float]] = defaultdict(list)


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


def _check_and_record_otp_ip_limit(client_ip: str) -> tuple[bool, int]:
    key = (client_ip or "unknown").strip()[:64]
    now = time.time()
    cutoff = now - OTP_RATE_LIMIT_WINDOW_SECONDS
    hits = [ts for ts in _otp_ip_hits.get(key, []) if ts > cutoff]
    if len(hits) >= OTP_IP_RATE_LIMIT_MAX_PER_HOUR:
        _otp_ip_hits[key] = hits
        retry_after = max(1, int(OTP_RATE_LIMIT_WINDOW_SECONDS - (now - hits[0])))
        return False, retry_after
    hits.append(now)
    _otp_ip_hits[key] = hits
    return True, 0


class OtpRequest(BaseModel):
    action: str
    phoneNumber: str
    code: Optional[str] = None
    channel: str = "sms"
    agentId: Optional[str] = None
    timezone: Optional[str] = None


@router.post("/telephony/otp")
async def telephony_otp(
    request: Request,
    body: OtpRequest,
    db: AsyncSession = Depends(get_db),
    user: Optional[User] = Depends(get_optional_active_user),
):
    require_phone()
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
        client_ip = _get_client_ip(request)
        if settings.cc_live:
            await consume("otp-ip", client_ip, OTP_IP_RATE_LIMIT_MAX_PER_HOUR, OTP_RATE_LIMIT_WINDOW_SECONDS)
            await consume("otp-phone", phone_e164, OTP_RATE_LIMIT_MAX_PER_HOUR, OTP_RATE_LIMIT_WINDOW_SECONDS)
        ip_allowed, ip_retry_after = _check_and_record_otp_ip_limit(client_ip)
        if not ip_allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many verification requests from this IP. Please wait before trying again.",
                headers={"Retry-After": str(ip_retry_after)},
            )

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
                logger.warning(
                    "Twilio Verify OTP send failed: %s",
                    twilio_telephony._redact_provider_text(exc),
                )
                raise HTTPException(
                    status_code=502,
                    detail="Could not send verification code. Check the phone number and try again.",
                ) from exc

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
                logger.warning(
                    "Twilio Verify OTP check failed: %s",
                    twilio_telephony._redact_provider_text(exc),
                )
                raise HTTPException(
                    status_code=502,
                    detail="Could not verify the code right now. Please try again.",
                ) from exc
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
            if user is None:
                raise HTTPException(
                    status_code=401,
                    detail="Sign in required to update an agent's verified phone number.",
                )
            tenant = await _require_tenant_access(db, body.agentId, user)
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
    user: User = Depends(get_current_active_user),
):
    """Starts a 2-minute live forwarding detection session for the tenant's assigned AI number."""
    tenant = await _require_tenant_access(db, agent_id, user)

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
    agent_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    """Polls Twilio inbound call logs & Vapi call sync to confirm a test forwarded call arrived."""
    tenant = await _require_tenant_access(db, agent_id, user)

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
