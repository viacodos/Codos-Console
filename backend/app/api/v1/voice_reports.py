from collections import defaultdict
from datetime import datetime, timedelta
import secrets
import time
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.services.voice_catalog import PLAN_USAGE_CONFIG, RECHARGE_PACK_CATALOG, WHOLESALE_VOICE_COST_PER_MIN
from app.services.voice_usage import _compute_call_billed_minutes, _is_simulated_call, _parse_duration_seconds_from_label
from app.core.database import get_db
from app.core.security import get_current_active_user, require_admin_reader
from app.models.user import User
from app.models.call_colleague import CcAppointment, CcQuotaPause, CcArchivedUsage, CcSyncJob, CcCallLog, CcMinuteRecharge, CcTenant
from app.services.vapi_service import set_vapi_phone_number_route
from app.api.v1.voice_common import _get_tenant_monthly_credit_state, _get_webhook_url, _is_admin, _require_tenant_access, _resolve_month_bounds
from app.api.v1.voice_calls import _sync_vapi_calls_for_tenant

router = APIRouter(tags=["CallColleague.ai"])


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

    simulated_calls = sum(_is_simulated_call(c) for c in calls)
    calls = [c for c in calls if not _is_simulated_call(c)]
    total_calls = len(calls)
    booked_calls = sum(1 for c in calls if c.status == "booked")
    transferred_calls = sum(1 for c in calls if c.status == "transferred")
    missed_calls = sum(1 for c in calls if c.status == "missed")
    conversion_rate = round((booked_calls / total_calls) * 100) if total_calls > 0 else 0

    total_talk_seconds = 0
    billed_minutes = 0
    real_billed_minutes = 0
    wholesale_cost = 0.0

    for c in calls:
        sec_col = int(getattr(c, "duration_seconds", 0) or 0)
        if sec_col == 60 and c.duration and c.duration != "1m 00s":
            call_secs = _parse_duration_seconds_from_label(c.duration)
        else:
            call_secs = max(0, sec_col)
        total_talk_seconds += call_secs

        call_billed = _compute_call_billed_minutes(c)
        billed_minutes += call_billed
        real_billed_minutes += call_billed

        cost_col = float(getattr(c, "estimated_cost_usd", 0) or 0)
        wholesale_cost += cost_col if cost_col > 0 else (call_billed * WHOLESALE_VOICE_COST_PER_MIN)

    plan_limit = int(cfg["limitMinutes"])
    recharge_balance = max(0, int(getattr(tenant, "recharge_minutes_balance", 0) or 0))
    effective_limit = max(1, plan_limit + recharge_balance)
    remaining = max(0, effective_limit - billed_minutes)
    overage_mins = max(0, billed_minutes - effective_limit)
    overage_rate = float(cfg["overageRate"])
    overage_cost = 0.0
    usage_pct = round(min(100.0, (billed_minutes / effective_limit) * 100.0), 1)
    credit_limit_reached = real_billed_minutes >= effective_limit
    alert_level = (
        "exceeded"
        if (overage_mins > 0 or credit_limit_reached)
        else "warning"
        if usage_pct >= 80
        else "ok"
    )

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
        "realBilledMinutes": real_billed_minutes,
        "simulatedCalls": simulated_calls,
        "planLimitMinutes": plan_limit,
        "rechargeMinutesBalance": recharge_balance,
        "effectiveLimitMinutes": effective_limit,
        "remainingMinutes": remaining,
        "overageMinutes": overage_mins,
        "overageRate": overage_rate,
        "overageCostUsd": overage_cost,
        "usagePct": usage_pct,
        "creditLimitReached": credit_limit_reached,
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
@router.get("/admin/call-colleague/usage/summary")
async def get_platform_usage_summary(
    month: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(require_admin_reader),
):
    """Returns server-side customer-wise voice usage & billing metrics across all tenants."""
    month_label, start_dt, end_dt = _resolve_month_bounds(month)

    tenants_res = await db.execute(
        select(CcTenant).order_by(CcTenant.created_at.desc())
    )
    tenants = tenants_res.scalars().all()
    owner_ids = {t.user_id for t in tenants if t.user_id}
    owners_by_id: dict[str, User] = {}
    if owner_ids:
        owners_res = await db.execute(select(User).where(User.id.in_(owner_ids)))
        for owner in owners_res.scalars().all():
            owners_by_id[owner.id] = owner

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
        {
            **_compute_tenant_usage(
                t,
                calls_by_tenant.get(t.id, []),
                appts_by_tenant.get(t.id, []),
                month_label,
            ),
            "userId": t.user_id,
            "canOpenCustomer": bool(
                (owner_user := owners_by_id.get(t.user_id))
                and owner_user.role == "user"
            ),
        }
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
    user: User = Depends(get_current_active_user),
):
    """Returns monthly usage breakdown and persisted minute recharge history for one tenant."""
    tenant = await _require_tenant_access(db, agent_id, user)

    month_label, start_dt, end_dt = _resolve_month_bounds(month)
    current_month_label, _, _ = _resolve_month_bounds(None)
    if not month or month_label == current_month_label:
        try:
            await _sync_vapi_calls_for_tenant(db, tenant)
        except Exception:
            pass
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

    usage = _compute_tenant_usage(tenant, calls, appts, month_label)
    if month_label == current_month_label:
        usage["accountBalance"] = await _get_tenant_monthly_credit_state(db, tenant)
    return {
        "usage": usage,
        "availableMonths": _build_available_months(),
        "recharges": [_serialize_recharge(r) for r in recharges_res.scalars().all()],
        "selfRechargeEnabled": settings.CC_ENVIRONMENT == "development" and settings.ALLOW_DEV_SELF_RECHARGE,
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
    user: User = Depends(get_current_active_user),
):
    """Credits prepaid voice minutes to a tenant's persistent PostgreSQL ledger."""
    if settings.CC_ENVIRONMENT != "development" or not settings.ALLOW_DEV_SELF_RECHARGE:
        raise HTTPException(
            status_code=403,
            detail="Self-service minute top-up requires Polar.sh billing or admin approval.",
        )
    tenant = await _require_tenant_access(db, agent_id, user)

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

    credit = await _get_tenant_monthly_credit_state(db, tenant)
    auto_resumed = False
    if await db.get(CcQuotaPause, tenant.id) and not credit["exhausted"]:
        await db.execute(delete(CcQuotaPause).where(CcQuotaPause.id == tenant.id))
        tenant.agent_active = True
        await db.commit()
        auto_resumed = True
        if tenant.vapi_phone_number_id:
            await set_vapi_phone_number_route(
                tenant.vapi_phone_number_id,
                assistant_id=tenant.vapi_assistant_id,
                server_url=_get_webhook_url(),
            )

    return {
        "recharged": True,
        "rechargeMinutesBalance": credit["rechargeMinutesBalance"],
        "autoResumed": auto_resumed,
        "agentActive": bool(tenant.agent_active),
        "remainingMinutes": credit["remainingMinutes"],
        "recharge": _serialize_recharge(entry),
    }


@router.get("/agents/{agent_id}/status")
async def agent_status(agent_id: str, db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_active_user)):
    tenant = await _require_tenant_access(db, agent_id, user)
    job = await db.get(CcSyncJob, tenant.id)
    balance = await _get_tenant_monthly_credit_state(db, tenant)
    return {"active": tenant.agent_active, "phoneConnected": bool(tenant.vapi_phone_number_id),
            "calendarConnected": tenant.google_calendar_connected, "balance": balance,
            "syncAttempts": job.attempts if job else 0, "syncError": job.error if job else None}


@router.get("/call-colleague/usage/ledger")
async def usage_ledger(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
                       db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    owner = select(CcTenant.id).where(CcTenant.user_id == user.id)
    calls = await db.scalars(select(CcCallLog).where(CcCallLog.tenant_id.in_(owner))
                             .order_by(CcCallLog.created_at.desc()).limit(offset + limit))
    packs = await db.scalars(select(CcMinuteRecharge).where(CcMinuteRecharge.tenant_id.in_(owner))
                             .order_by(CcMinuteRecharge.created_at.desc()).limit(offset + limit))
    entries = [{"id": c.id, "agentId": c.tenant_id, "minutes": -_compute_call_billed_minutes(c),
                "createdAt": c.created_at} for c in calls]
    entries.extend({"id": p.id, "agentId": p.tenant_id, "minutes": p.minutes,
                    "createdAt": p.created_at, "expiresAt": p.expires_at} for p in packs)
    history = await db.scalars(select(CcArchivedUsage).where(CcArchivedUsage.owner == user.id)
                               .order_by(CcArchivedUsage.created_at.desc()).limit(offset + limit))
    entries.extend({"id": e.id, "agentId": e.agent_id, "minutes": e.minutes,
                    "createdAt": e.created_at, "expiresAt": e.expires_at} for e in history)
    entries.sort(key=lambda entry: entry["createdAt"], reverse=True)
    return {"entries": entries[offset:offset + limit]}
