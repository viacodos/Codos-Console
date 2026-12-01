"""Current SkyBeak usage for signed-in users and a zeroed guest view."""

from datetime import datetime

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_optional_active_user
from app.models.skybeak import UsageLog
from app.models.user import User, UserServiceSubscription

router = APIRouter(prefix="/usage", tags=["Usage"])


@router.get("/current")
async def current_usage(
    user: User | None = Depends(get_optional_active_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.utcnow()
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    next_month = (month_start.replace(year=month_start.year + 1, month=1)
                  if month_start.month == 12 else month_start.replace(month=month_start.month + 1))
    requests = tokens = 0
    average_latency_ms = 0.0
    plan = None
    if user:
        totals = await db.execute(select(
            func.count(UsageLog.id),
            func.coalesce(func.sum(UsageLog.prompt_tokens + UsageLog.completion_tokens), 0),
            func.coalesce(func.avg(UsageLog.latency_ms), 0),
        ).where(UsageLog.user_id == user.id,
                UsageLog.created_at >= month_start,
                UsageLog.created_at < next_month))
        requests, tokens, average_latency_ms = totals.one()
        subscription = await db.scalar(select(UserServiceSubscription).where(
            UserServiceSubscription.user_id == user.id,
            UserServiceSubscription.service_type == "skybeak",
        ))
        plan = subscription.plan if subscription else None
    return {
        "user_id": user.id if user else None,
        "period_start": month_start.isoformat() + "Z",
        "period_end": next_month.isoformat() + "Z",
        "plan": plan,
        "usage": {"requests": int(requests), "tokens": int(tokens),
                  "average_latency_ms": round(float(average_latency_ms), 1)},
        # The platform has no credit ledger; null avoids reporting a fabricated balance.
        "credits": {"used": None, "remaining": None, "balance": None},
    }
