"""Current SkyBeak usage for signed-in users and a zeroed guest view."""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_active_user, get_optional_active_user
from app.models.skybeak import ApiKey, UsageLog
from app.models.marketplace import GatewayUsageLog, MarketplaceProduct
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

@router.get("/marketplace/{slug}")
async def marketplace_usage(slug: str, user: User = Depends(get_current_active_user),
                            db: AsyncSession = Depends(get_db)):
    today = datetime.now(timezone.utc).date()
    start = today - timedelta(days=13)
    stop = today + timedelta(days=1)
    start_dt = datetime(start.year, start.month, start.day)
    stop_dt = datetime(stop.year, stop.month, stop.day)
    log = GatewayUsageLog
    scoped = (select(log).join(ApiKey, ApiKey.id == log.customer_key_id)
              .join(MarketplaceProduct, MarketplaceProduct.id == log.product_id)
              .where(ApiKey.user_id == user.id, MarketplaceProduct.slug == slug,
                     log.created_at >= start_dt, log.created_at < stop_dt))
    day = func.date(log.created_at)
    daily = (await db.execute(scoped.with_only_columns(
        day, func.count(log.id), func.sum(case((log.status_code.between(200, 299), 1), else_=0)),
        func.sum(log.latency_ms)).group_by(day))).all()
    counts = {str(d): int(c) for d, c, _, _ in daily}
    total = sum(int(row[1]) for row in daily)
    successes = sum(int(row[2] or 0) for row in daily)
    latency_sum = sum(int(row[3] or 0) for row in daily)
    recent = (await db.scalars(scoped.order_by(log.created_at.desc(), log.id.desc()).limit(50))).all()
    return {
        "requests": total,
        "successes": successes,
        "averageLatency": round(latency_sum / total) if total else None,
        "daily": [{"date": str(start + timedelta(days=i)),
                   "requests": counts.get(str(start + timedelta(days=i)), 0)} for i in range(14)],
        "records": [{"id": row.id, "timestamp": row.created_at.isoformat() + "Z",
                     "method": row.method, "endpoint": row.endpoint, "statusCode": row.status_code,
                     "latencyMs": row.latency_ms} for row in recent],
    }
