"""Server-owned Call Colleague permissions and live provider readiness."""
from datetime import datetime
from fastapi import HTTPException
from sqlalchemy import select

from app.core.config import settings
from app.models.call_colleague import CcBillingEvent
from app.models.user import User, UserServiceSubscription
from app.services import twilio_telephony

TIERS = {"starter": "starter", "pro": "growth", "enterprise": "enterprise"}


async def subscription_for(db, owner):
    return await db.scalar(select(UserServiceSubscription).where(
        UserServiceSubscription.user_id == owner,
        UserServiceSubscription.service_type == "call_colleague",
    ))


async def latest_period(db, owner):
    return await db.scalar(select(CcBillingEvent).where(
        CcBillingEvent.owner == owner, CcBillingEvent.period_start.is_not(None)
    ).order_by(CcBillingEvent.occurred_at.desc()).limit(1))


async def active_tier(db, owner):
    if await db.scalar(select(User.account_status).where(User.id==owner)) != "active":
        raise HTTPException(403, "Customer account unavailable")
    sub = await subscription_for(db, owner)
    if not sub or sub.status != "active" or sub.plan not in TIERS:
        raise HTTPException(403, "An active Call Colleague subscription is required")
    period = await latest_period(db, owner)
    if period and period.period_end <= datetime.utcnow():
        raise HTTPException(403, "Subscription expired")
    return TIERS[sub.plan]


def require_voice():
    if settings.cc_live and not (settings.VAPI_PRIVATE_API_KEY and settings.VAPI_WEBHOOK_SECRET):
        raise HTTPException(503, "Live voice service is not configured")


def require_phone():
    if settings.cc_live and not twilio_telephony.is_twilio_configured():
        raise HTTPException(503, "Live telephony is not configured")
