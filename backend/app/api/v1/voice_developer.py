import hashlib
import logging
import secrets
import time
from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.services.voice_limits import consume
from app.services.voice_access import active_tier, require_voice
from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.user import User
from app.models.call_colleague import CcAppointment, CcCallLog, CcTenant, CcVoiceApiKey
from app.services.vapi_service import _is_cross_country_transfer, _resolve_country_dial_prefix, dispatch_vapi_outbound_call, normalize_e164
from app.api.v1.voice_common import _enforce_post_call_quota, _find_tenant, _get_accessible_tenant_ids, _get_tenant_monthly_credit_state, _is_admin, _require_tenant_access, _serialize_appointment, _serialize_call, _serialize_tenant

router = APIRouter(tags=["CallColleague.ai"])
logger = logging.getLogger("call_colleague.developer")


@router.get("/voice/keys")
async def list_voice_keys(
    tenantId: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    stmt = select(CcVoiceApiKey).order_by(CcVoiceApiKey.created_at.desc())
    if tenantId:
        target_tenant = await _require_tenant_access(db, tenantId, user)
        stmt = stmt.where(CcVoiceApiKey.tenant_id == target_tenant.id)
    elif not _is_admin(user):
        owned_ids = await _get_accessible_tenant_ids(db, user)
        if not owned_ids:
            return {"keys": []}
        stmt = stmt.where(CcVoiceApiKey.tenant_id.in_(owned_ids))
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
async def mint_voice_key(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    body = await request.json() if await request.body() else {}
    requested_tid = (body.get("tenantId") or "").strip() or None
    if requested_tid:
        target_tenant = await _require_tenant_access(db, requested_tid, user)
    else:
        stmt = select(CcTenant)
        if not _is_admin(user):
            stmt = stmt.where(
                CcTenant.user_id == user.id
            )
        res = await db.execute(stmt.order_by(CcTenant.created_at.desc()).limit(1))
        target_tenant = res.scalar_one_or_none()
    if not target_tenant:
        raise HTTPException(
            status_code=400,
            detail="Deploy an AI agent workspace before minting a Voice API key.",
        )
    if not _is_admin(user):
        await active_tier(db, target_tenant.user_id)
    tenant_id = target_tenant.id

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
async def revoke_voice_key(
    id: str = Query(...),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    res = await db.execute(select(CcVoiceApiKey).where(CcVoiceApiKey.id == id))
    key_row = res.scalar_one_or_none()
    if not key_row:
        raise HTTPException(status_code=404, detail="Voice API key not found")
    await _require_tenant_access(db, key_row.tenant_id, user)
    await db.delete(key_row)
    await db.commit()
    return {"revoked": True, "id": id}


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
    if settings.cc_live:
        await active_tier(db, tenant.user_id)
        await consume("developer", api_key.id, 120, 60)
    return api_key, tenant


@router.get("/voice/v1/agent")
async def developer_get_agent(
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Returns the authenticated workspace's AI receptionist configuration."""
    api_key, tenant = await _authenticate_voice_api_key(
        db, authorization, x_api_key, required_scopes=("voice:vapi-assistant",)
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
    offset: int = Query(default=0, ge=0),
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Lists call logs & transcripts scoped strictly to the API key's tenant."""
    _, tenant = await _authenticate_voice_api_key(
        db, authorization, x_api_key, required_scopes=("voice:vapi-assistant",)
    )
    res = await db.execute(
        select(CcCallLog)
        .where(CcCallLog.tenant_id == tenant.id)
        .order_by(CcCallLog.created_at.desc())
        .offset(offset).limit(limit)
    )
    calls = [_serialize_call(c) for c in res.scalars().all()]
    return {"tenantId": tenant.id, "count": len(calls), "calls": calls}


@router.get("/voice/v1/appointments")
async def developer_list_appointments(
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Lists AI-booked appointments scoped strictly to the API key's tenant."""
    _, tenant = await _authenticate_voice_api_key(
        db, authorization, x_api_key, required_scopes=("voice:vapi-assistant",)
    )
    res = await db.execute(
        select(CcAppointment)
        .where(CcAppointment.tenant_id == tenant.id)
        .order_by(CcAppointment.created_at.desc())
        .offset(offset).limit(limit)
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
        required_scopes=("voice:outbound-call",),
    )

    require_voice()
    await active_tier(db, tenant.user_id)
    await _enforce_post_call_quota(db, tenant)
    if not tenant.agent_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Agent is currently paused in the Admin Portal.",
        )

    credit = await _get_tenant_monthly_credit_state(db, tenant)
    if credit["exhausted"]:
        await _enforce_post_call_quota(db, tenant)
        raise HTTPException(
            status_code=402,
            detail=(
                f"Monthly voice credit limit reached ({credit['usedMinutes']}/"
                f"{credit['effectiveLimitMinutes']} mins). Add a minute top-up pack to resume outbound calling."
            ),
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
            "remainingMinutes": credit["remainingMinutes"],
            "maxCallDurationSeconds": credit["maxCallDurationSeconds"],
            "message": "Dry-run validated! Set dryRun=false to place a live outbound call.",
        }

    try:
        return await dispatch_vapi_outbound_call(
            assistant_id=tenant.vapi_assistant_id or tenant.id,
            phone_number_id=tenant.vapi_phone_number_id,
            customer_number=target_e164,
            customer_name=body.customerName,
            first_message_override=body.firstMessage,
            max_duration_seconds=credit["maxCallDurationSeconds"],
        )
    except RuntimeError as exc:
        logger.warning("Vapi outbound call dispatch failed for tenant %s: %s", tenant.id, exc)
        raise HTTPException(
            status_code=502,
            detail="Outbound call dispatch was rejected by the voice provider.",
        ) from exc
