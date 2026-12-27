from datetime import datetime, timedelta, timezone
import base64
import hashlib
import hmac
import json
import time
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.services.voice_messages import send_message
from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.user import User
from app.models.call_colleague import CcAppointment
from app.services import booking_tools, google_calendar
from app.api.v1.voice_common import _find_tenant, _get_accessible_tenant_ids, _is_admin, _require_tenant_access, _serialize_appointment

router = APIRouter(tags=["CallColleague.ai"])


@router.get("/appointments")
async def list_appointments(
    tenantId: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    stmt = select(CcAppointment).order_by(CcAppointment.created_at.desc())
    if tenantId:
        target_tenant = await _require_tenant_access(db, tenantId, user)
        stmt = stmt.where(CcAppointment.tenant_id == target_tenant.id)
    elif not _is_admin(user):
        owned_ids = await _get_accessible_tenant_ids(db, user)
        if not owned_ids:
            return {"appointments": []}
        stmt = stmt.where(CcAppointment.tenant_id.in_(owned_ids))
    res = await db.execute(stmt)
    return {"appointments": [_serialize_appointment(a) for a in res.scalars().all()]}


class AppointmentPatchRequest(BaseModel):
    status: Optional[Literal["cancelled", "confirmed", "rescheduled"]] = None
    dateTime: Optional[str] = None


@router.patch("/appointments/{appointment_id}")
async def update_appointment(
    appointment_id: str,
    body: AppointmentPatchRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    res = await db.execute(select(CcAppointment).where(CcAppointment.id == appointment_id))
    apt = res.scalar_one_or_none()
    if not apt:
        raise HTTPException(status_code=404, detail="Appointment not found")
    tenant = await _require_tenant_access(db, apt.tenant_id, user)
    await booking_tools.lock_schedule(db, tenant)
    await db.refresh(apt)
    if apt.status == "cancelled" or (body.dateTime and body.status == "cancelled"):
        raise HTTPException(409, "Cancelled appointments cannot be moved")
    if not body.dateTime and body.status not in ("confirmed", "cancelled"):
        raise HTTPException(422, "Choose a new appointment time or status")
    if body.dateTime:
        tz = booking_tools.tenant_tz(tenant)
        try:
            local = datetime.strptime(body.dateTime, "%Y-%m-%dT%H:%M")
        except ValueError:
            raise HTTPException(422, "Choose a date and time in the business timezone")
        start = local.replace(tzinfo=tz)
        end = start + timedelta(minutes=apt.duration_minutes or 30)
        if (start <= datetime.now(tz) or start.utcoffset() != start.replace(fold=1).utcoffset()
                or not booking_tools.within_hours(start, end, booking_tools._hours_for(tenant, start.date()))):
            raise HTTPException(409, "Choose a future slot within opening hours")
        others = await db.scalars(select(CcAppointment).where(
            CcAppointment.tenant_id == tenant.id, CcAppointment.id != apt.id,
            CcAppointment.status != "cancelled", CcAppointment.starts_at.is_not(None),
            CcAppointment.starts_at < end.replace(tzinfo=None)))
        if any(a.starts_at + timedelta(minutes=a.duration_minutes or 30) > local for a in others):
            raise HTTPException(409, "That slot is already taken")
    if apt.gcal_event_id and (body.dateTime or body.status == "cancelled"):
        integ = await google_calendar.get_integration(db, tenant.id)
        if not integ:
            raise HTTPException(409, "Reconnect the linked calendar")
        try:
            if body.dateTime:
                if not await google_calendar.move_event(tenant, integ, apt.gcal_event_id, start, end):
                    raise HTTPException(409, "That calendar slot is unavailable")
            else:
                await google_calendar.delete_event(tenant.id, integ, apt.gcal_event_id)
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(502, "Could not update Google Calendar")
    if body.dateTime:
        apt.starts_at = local
        apt.starts_utc = start.astimezone(timezone.utc).replace(tzinfo=None)
        if apt.sms_consent_at:
            apt.confirmation_state = "pending"
            apt.reminder_state = "pending" if apt.starts_utc > datetime.utcnow() + timedelta(days=1) else None
        apt.date_time = start.strftime("%A, %d %B %Y, %I:%M %p")
        apt.status = "rescheduled"
    else:
        apt.status = body.status

    await db.commit()
    return {"appointment": _serialize_appointment(apt)}


@router.post("/appointments/{appointment_id}")
async def send_appointment_reminder(
    appointment_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    res = await db.execute(select(CcAppointment).where(CcAppointment.id == appointment_id))
    apt = res.scalar_one_or_none()
    if not apt:
        raise HTTPException(status_code=404, detail="Appointment not found")
    await _require_tenant_access(db, apt.tenant_id, user)

    if not apt.sms_consent_at or apt.status == "cancelled":
        raise HTTPException(409, "Reminders require an active appointment and SMS consent")
    await send_message(apt, "Reminder")
    return {"sent": True, "deliveryMode": "twilio", "recipient": apt.client_phone}


def _oauth_state_secret() -> bytes:
    secret = settings.AUTH_JWT_SECRET or settings.DB_CREDENTIAL_ENCRYPTION_KEY
    return secret.encode()


def _sign_oauth_state(tenant_id: str, ttl_seconds: int = 900) -> str:
    payload_bytes = json.dumps(
        {"tid": tenant_id, "exp": int(time.time()) + ttl_seconds},
        separators=(",", ":"),
    ).encode()
    payload_b64 = base64.urlsafe_b64encode(payload_bytes).rstrip(b"=").decode()
    sig_b64 = base64.urlsafe_b64encode(
        hmac.new(_oauth_state_secret(), payload_b64.encode(), hashlib.sha256).digest()
    ).rstrip(b"=").decode()
    return f"{payload_b64}.{sig_b64}"


def _verify_oauth_state(state: str) -> Optional[str]:
    try:
        payload_b64, sig_b64 = state.split(".", 1)
        expected_sig = base64.urlsafe_b64encode(
            hmac.new(_oauth_state_secret(), payload_b64.encode(), hashlib.sha256).digest()
        ).rstrip(b"=").decode()
        if not hmac.compare_digest(sig_b64, expected_sig):
            return None
        padded = payload_b64 + "=" * (-len(payload_b64) % 4)
        claims = json.loads(base64.urlsafe_b64decode(padded))
        tid = claims.get("tid")
        exp = claims.get("exp", 0)
        if not isinstance(tid, str) or not tid or not isinstance(exp, (int, float)) or exp < time.time():
            return None
        return tid
    except Exception:
        return None


@router.get("/integrations/google/connect")
async def google_calendar_connect(
    agentId: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    if not google_calendar.is_configured():
        raise HTTPException(
            status_code=503,
            detail="Google Calendar sync is unavailable. Contact your administrator to enable it.",
        )
    tenant = await _require_tenant_access(db, agentId, user)
    return {"authUrl": google_calendar.build_auth_url(_sign_oauth_state(tenant.id))}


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

    tenant_id = _verify_oauth_state(state)
    if not tenant_id:
        return RedirectResponse(f"{back}/console?gcal=error")

    tenant = await _find_tenant(db, agent_id=tenant_id)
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
async def google_calendar_disconnect(
    agent_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    tenant = await _require_tenant_access(db, agent_id, user)
    integ = await google_calendar.get_integration(db, tenant.id)
    if integ:
        await db.delete(integ)
    tenant.google_calendar_connected = False
    tenant.calendar_email = ""
    await db.commit()
    return {"disconnected": True}

@router.post("/appointments/{appointment_id}/sync")
async def sync_appointment(appointment_id: str, db: AsyncSession = Depends(get_db),
                           user: User = Depends(get_current_active_user)):
    appointment = await db.get(CcAppointment, appointment_id)
    if not appointment:
        raise HTTPException(404, "Appointment not found")
    tenant = await _require_tenant_access(db, appointment.tenant_id, user)
    if not appointment.gcal_event_id:
        raise HTTPException(409, "No linked event")
    try:
        await booking_tools.sync_linked_booking(db, tenant, appointment)
    except ValueError:
        raise HTTPException(409, "Check the changed calendar slot for conflicts")
    except Exception:
        raise HTTPException(502, "Could not refresh the linked calendar event")
    return {"appointment": _serialize_appointment(appointment)}
