"""Consent-gated booking notifications. Ambiguous submissions require review."""
from datetime import datetime, timedelta

import httpx
from fastapi import HTTPException
from sqlalchemy import or_, select

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.call_colleague import CcAppointment


def enabled():
    return bool(settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN
                and settings.TWILIO_PHONE_NUMBER and not settings.TWILIO_DRY_RUN)


async def send_message(apt, label):
    if not enabled():
        raise HTTPException(503, "SMS sender unavailable")
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(
            f"https://api.twilio.com/2010-04-01/Accounts/{settings.TWILIO_ACCOUNT_SID}/Messages.json",
            auth=(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN),
            data={"To": apt.client_phone, "From": settings.TWILIO_PHONE_NUMBER,
                  "Body": f"{label}: Your appointment is confirmed for {apt.date_time}."},
        )
    if response.status_code >= 400:
        raise HTTPException(502, "Twilio rejected the message")


async def process_message():
    if not enabled():
        return False
    async with AsyncSessionLocal.begin() as db:
        now = datetime.utcnow()
        apt = await db.scalar(select(CcAppointment).where(
            CcAppointment.sms_consent_at.is_not(None), CcAppointment.status != "cancelled",
            CcAppointment.starts_utc > now, or_(
                CcAppointment.confirmation_state == "pending",
                (CcAppointment.reminder_state == "pending") & (CcAppointment.starts_utc <= now + timedelta(days=1))
            )
        ).order_by(CcAppointment.starts_utc).limit(1).with_for_update(skip_locked=True))
        if not apt:
            return False
        confirmation = apt.confirmation_state == "pending"
        field = "confirmation_state" if confirmation else "reminder_state"
        try:
            await send_message(apt, "Confirmation" if confirmation else "Reminder")
        except (HTTPException, httpx.HTTPError):
            setattr(apt, field, "review")
        else:
            setattr(apt, field, "submitted")
        return True
