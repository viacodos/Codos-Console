from datetime import datetime, timezone
import re
from typing import Any, Optional
from fastapi import HTTPException, Request
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only, selectinload
from app.core.config import settings
from app.services.voice_catalog import PLAN_USAGE_CONFIG
from app.services.voice_usage import _compute_call_billed_minutes, account_balance
from app.services.voice_access import latest_period, TIERS, subscription_for
from app.models.user import User
from app.models.call_colleague import CcAppointment, CcQuotaPause, CcArchivedUsage, CcCallLog, CcMinuteRecharge, CcTenant
from app.services import google_calendar
from app.services.vapi_service import set_vapi_phone_number_route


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
        "virtualPhoneNumber": t.virtual_phone_number or "",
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
        "googleCalendarConfigured": google_calendar.is_configured(),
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
        "durationSeconds": int(c.duration_seconds or 0),
        "billedMinutes": _compute_call_billed_minutes(c),
        "estimatedCostUsd": float(getattr(c, "estimated_cost_usd", 0) or 0),
        "createdAt": c.created_at.isoformat() if getattr(c, "created_at", None) else None,
        "status": c.status,
        "sentiment": c.sentiment,
        "serviceRequested": c.service_requested,
        "summary": c.summary,
        "recordingUrl": c.recording_url if settings.CC_RECORDING_ENABLED else None,
        "transcript": c.transcript if settings.CC_ARTIFACT_RETENTION_DAYS or not settings.cc_live else [],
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
        "smsConsent": bool(a.sms_consent_at),
        "reminderState": a.reminder_state,
        "startsUtc": a.starts_utc.isoformat() + "Z" if a.starts_utc else None,
        "durationMinutes": a.duration_minutes,
        "price": float(a.price),
        "status": a.status,
        "bookedVia": a.booked_via,
    }


async def _find_tenant(
    db: AsyncSession, agent_id: Optional[str] = None, phone_number: Optional[str] = None
) -> Optional[CcTenant]:
    stmt = select(CcTenant).options(*_tenant_load_options())
    if agent_id:
        stmt = stmt.where(or_(CcTenant.id == agent_id, CcTenant.vapi_assistant_id == agent_id))
    else:
        digits = re.sub(r"\D", "", phone_number or "")
        if not digits:
            return None
        stmt = stmt.where(func.regexp_replace(CcTenant.virtual_phone_number, "[^0-9]", "", "g") == digits)
    matches = (await db.scalars(stmt.limit(2))).all()
    return matches[0] if len(matches) == 1 else None


def _is_admin(user: User) -> bool:
    return settings.CC_ENVIRONMENT == "development" and getattr(user, "role", "user") == "admin"


def _can_access_tenant(tenant: CcTenant, user: User) -> bool:
    if _is_admin(user):
        return True
    if tenant.user_id and tenant.user_id == user.id:
        return True
    return False


async def _get_accessible_tenant_ids(db: AsyncSession, user: User) -> list[str]:
    stmt = select(CcTenant.id)
    if not _is_admin(user):
        stmt = stmt.where(
            CcTenant.user_id == user.id
        )
    res = await db.execute(stmt)
    return [row[0] for row in res.all()]


async def _require_tenant_access(
    db: AsyncSession, agent_id: str, user: User
) -> CcTenant:
    tenant = await _find_tenant(db, agent_id=agent_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Agent not found")
    if not _can_access_tenant(tenant, user):
        raise HTTPException(
            status_code=403,
            detail="You do not have permission to access this agent workspace.",
        )
    return tenant


def _get_client_ip(request: Request) -> str:
    # Trusted proxy handling belongs to the ASGI server.
    return request.client.host if request.client else "unknown"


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


def _get_webhook_url() -> str:
    return f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague"


async def _get_tenant_monthly_credit_state(
    db: AsyncSession, tenant: CcTenant
) -> dict[str, Any]:
    sub = await subscription_for(db, tenant.user_id)
    tier = TIERS.get(sub.plan) if sub else tenant.plan_tier
    limit = PLAN_USAGE_CONFIG.get(tier, PLAN_USAGE_CONFIG["starter"])["limitMinutes"]
    owner = select(CcTenant.id).where(CcTenant.user_id == tenant.user_id)
    anchor = (sub.created_at.astimezone(timezone.utc).replace(tzinfo=None)
              if sub else tenant.billing_cycle_anchor)
    period = await latest_period(db, tenant.user_id)
    if period:
        anchor = period.period_start
    calls = (await db.scalars(select(CcCallLog).where(
        CcCallLog.tenant_id.in_(owner)).options(load_only(
            CcCallLog.id, CcCallLog.vapi_call_id, CcCallLog.created_at,
            CcCallLog.duration_seconds, CcCallLog.duration, CcCallLog.status,
            CcCallLog.summary)))).all()
    packs = (await db.scalars(select(CcMinuteRecharge).where(
        CcMinuteRecharge.tenant_id.in_(owner)))).all()
    archived = await db.scalars(select(CcArchivedUsage).where(CcArchivedUsage.owner == tenant.user_id))
    for entry in archived:
        (packs if entry.expires_at else calls).append(entry)
    credit = account_balance(anchor, datetime.utcnow(), limit, calls, packs)
    credit["maxCallDurationSeconds"] = min(settings.VAPI_LIVE_MAX_DURATION_SECONDS, credit["remainingSeconds"])
    return credit


async def _enforce_post_call_quota(
    db: AsyncSession, tenant: CcTenant
) -> dict[str, Any]:
    """Auto-pauses a tenant and unbinds its Vapi phone route if monthly credits are exhausted."""
    credit = await _get_tenant_monthly_credit_state(db, tenant)
    if not credit["exhausted"] and await db.get(CcQuotaPause, tenant.id):
        await db.execute(delete(CcQuotaPause).where(CcQuotaPause.id == tenant.id))
        tenant.agent_active = True
        await db.commit()
    if credit["exhausted"] and tenant.agent_active:
        await db.merge(CcQuotaPause(id=tenant.id))
        tenant.agent_active = False
        await db.commit()
        if tenant.vapi_phone_number_id:
            await set_vapi_phone_number_route(
                tenant.vapi_phone_number_id,
                assistant_id=None,
                server_url=_get_webhook_url(),
            )
    return credit
