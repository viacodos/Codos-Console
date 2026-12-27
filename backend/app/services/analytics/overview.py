"""Overview analytics orchestrator combining balances, services, daily series, and alerts."""

from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.analytics.date_ranges import DateWindow
from app.services.analytics.marketplace import build_marketplace_analytics
from app.services.analytics.skybeak import build_skybeak_analytics
from app.services.analytics.voice import build_voice_analytics
from app.services.service_balances import read_service_balances
from app.services.usage_alerts import evaluate_account_alerts


async def _run_isolated(db: AsyncSession, coro_fn):
    """Run a read section inside a savepoint so optional/failing sources do not break healthy sections."""
    try:
        async with db.begin_nested():
            return await coro_fn(), True
    except HTTPException:
        raise
    except Exception:
        return None, False


async def build_analytics_snapshot(
    db: AsyncSession,
    user_id: str,
    window: DateWindow,
    service: str = "overview",
    agent_id: str | None = None,
    model_id: str | None = None,
    product_id: str | None = None,
    channel: str | None = None,
) -> dict[str, Any]:
    balances = await read_service_balances(db, user_id)

    voice_data = None
    skybeak_data = None
    marketplace_data = None
    voice_ok = balances.availability["voice"]
    skybeak_ok = balances.availability["skybeak"]
    marketplace_ok = balances.availability["marketplace"]

    if service in ("overview", "voice"):
        voice_data, section_ok = await _run_isolated(
            db,
            lambda: build_voice_analytics(
                db, user_id, window, agent_id=agent_id if service == "voice" else None
            ),
        )
        voice_ok = voice_ok and section_ok

    if service in ("overview", "skybeak"):
        skybeak_data, section_ok = await _run_isolated(
            db,
            lambda: build_skybeak_analytics(
                db,
                user_id,
                window,
                model_id=model_id if service == "skybeak" else None,
                channel=channel if service == "skybeak" else None,
            ),
        )
        skybeak_ok = skybeak_ok and section_ok

    if service in ("overview", "marketplace"):
        marketplace_data, section_ok = await _run_isolated(
            db,
            lambda: build_marketplace_analytics(
                db, user_id, window, product_id=product_id if service == "marketplace" else None
            ),
        )
        marketplace_ok = marketplace_ok and section_ok

    alerts_result = await _run_isolated(db, lambda: evaluate_account_alerts(db, user_id, balances=balances))
    alerts_list = alerts_result[0] if alerts_result[1] and alerts_result[0] is not None else []

    voice_daily_map = {d["date"]: d["billedMinutes"] for d in (voice_data["daily"] if voice_data else [])}
    skybeak_daily_map = {d["date"]: d["totalTokens"] for d in (skybeak_data["daily"] if skybeak_data else [])}
    mp_daily_map = {d["date"]: d for d in (marketplace_data["daily"] if marketplace_data else [])}

    daily_usage = []
    for day in window.local_dates:
        mp_entry = mp_daily_map.get(day)
        daily_usage.append(
            {
                "date": day,
                "voiceMinutes": voice_daily_map.get(day, 0) if voice_data is not None else None,
                "aiTokens": skybeak_daily_map.get(day, 0) if skybeak_data is not None else None,
                "apiRequests": (mp_entry["requests"] if mp_entry else 0) if marketplace_data is not None else None,
                "marketplaceCents": (
                    mp_entry["consumedCents"]
                    if (marketplace_data is not None and marketplace_data.get("ledgerAvailable") and mp_entry is not None)
                    else None
                ),
            }
        )

    return {
        "period": {
            "start": window.start_date.isoformat(),
            "end": window.end_date.isoformat(),
            "timezone": window.timezone_name,
        },
        "service": service,
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "balancesSnapshotAt": balances.snapshot_at,
        "balances": {
            "minutes": balances.minutes,
            "minutesAllocation": balances.minutes_allocation,
            "minutesUsedInCycle": balances.minutes_used_in_cycle,
            "minutesPlanLimit": balances.minutes_plan_limit,
            "minutesRechargeRemaining": balances.minutes_recharge_remaining,
            "minutesCycleStart": balances.minutes_cycle_start,
            "tokens": balances.tokens,
            "tokensAllocation": balances.tokens_allocation,
            "tokensAsOf": balances.tokens_as_of,
            "prepaidCents": balances.prepaid_cents,
        },
        "availability": {
            "voice": voice_ok,
            "skybeak": skybeak_ok,
            "marketplace": marketplace_ok,
            "marketplaceLedger": bool(marketplace_data["ledgerAvailable"]) if marketplace_data is not None else False,
        },
        "voice": voice_data,
        "skybeak": skybeak_data,
        "marketplace": marketplace_data,
        "dailyUsage": daily_usage,
        "alerts": alerts_list,
        "coverage": {
            "voiceDirection": bool(voice_data and voice_data.get("directionCoverage") and voice_data["directionCoverage"]["status"] != "unavailable"),
            "skybeakFailures": bool(skybeak_data and skybeak_data.get("failureCoverage") and skybeak_data["failureCoverage"]["status"] != "unavailable"),
            "gatewayRejections": bool(marketplace_data and marketplace_data.get("rejectionCoverage") and marketplace_data["rejectionCoverage"]["status"] != "unavailable"),
            "voiceDirectionDetail": voice_data.get("directionCoverage") if voice_data else None,
            "skybeakFailuresDetail": skybeak_data.get("failureCoverage") if skybeak_data else None,
            "gatewayRejectionsDetail": marketplace_data.get("rejectionCoverage") if marketplace_data else None,
        },
    }
