"""Customer-scoped Call Colleague voice analytics (Milestone 1)."""

from collections import defaultdict
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only

from app.models.call_colleague import CcAppointment, CcArchivedUsage, CcCallLog, CcTenant
from app.services.analytics.coverage import read_metric_coverage
from app.services.analytics.date_ranges import DateWindow, to_local_date_and_hour
from app.services.voice_usage import (
    _compute_call_billed_minutes,
    _is_simulated_call,
    _parse_duration_seconds_from_label,
)


def _effective_duration_seconds(call: CcCallLog) -> tuple[int, bool]:
    """Return (duration_seconds, is_estimated_default)."""
    sec_col = int(getattr(call, "duration_seconds", 0) or 0)
    raw_label = getattr(call, "duration", None)
    if sec_col == 60 and raw_label and raw_label != "1m 00s":
        return max(0, _parse_duration_seconds_from_label(raw_label)), False
    is_estimated = sec_col == 60 and (not raw_label or raw_label == "1m 00s")
    return max(0, sec_col), is_estimated


def _classify_outcome(status: str | None) -> str:
    val = (status or "").strip().lower()
    if val == "booked":
        return "booked"
    if val == "transferred":
        return "transferred"
    if not val or val == "unknown":
        return "unknown"
    return "other"


async def build_voice_analytics(
    db: AsyncSession,
    user_id: str,
    window: DateWindow,
    agent_id: str | None = None,
) -> dict[str, Any]:
    tenants = (
        await db.scalars(
            select(CcTenant)
            .where(CcTenant.user_id == user_id)
            .options(load_only(CcTenant.id, CcTenant.business_name, CcTenant.agent_active, CcTenant.plan_tier))
            .order_by(CcTenant.created_at, CcTenant.id)
        )
    ).all()

    tenant_map = {t.id: t for t in tenants}
    if agent_id is not None and agent_id not in tenant_map:
        raise HTTPException(status_code=404, detail="Voice agent not found.")

    agents_options = [
        {"id": t.id, "name": t.business_name, "active": bool(t.agent_active)}
        for t in tenants
    ]

    daily_calls: dict[str, int] = defaultdict(int)
    daily_minutes: dict[str, int] = defaultdict(int)
    daily_outcomes: dict[str, dict[str, int]] = {
        d: {"booked": 0, "transferred": 0, "other": 0, "unknown": 0}
        for d in window.local_dates
    }
    hourly_calls = [0] * 24
    hourly_started_calls = [0] * 24
    started_at_count = 0

    direction_coverage = await read_metric_coverage(db, "voice_direction", window)
    dir_inbound = 0
    dir_outbound = 0
    dir_unknown = 0
    inbound_answered = 0
    inbound_missed = 0
    inbound_unknown_outcome = 0
    transfer_attempted_n = 0
    transfer_completed_n = 0

    outcome_counts = {"booked": 0, "transferred": 0, "other": 0, "unknown": 0}
    agent_stats: dict[str, dict[str, Any]] = {}
    for t in tenants:
        if agent_id is None or t.id == agent_id:
            agent_stats[t.id] = {
                "agentId": t.id,
                "agentName": t.business_name,
                "active": bool(t.agent_active),
                "totalCalls": 0,
                "billedMinutes": 0,
                "bookedCalls": 0,
                "transferredCalls": 0,
                "validDurationSum": 0,
                "validDurationCount": 0,
            }

    total_calls = 0
    billed_minutes = 0
    valid_duration_sum = 0
    valid_duration_count = 0
    estimated_duration_calls = 0
    simulated_excluded = 0

    if tenant_map:
        calls_stmt = (
            select(CcCallLog)
            .join(CcTenant, CcCallLog.tenant_id == CcTenant.id)
            .where(
                CcTenant.user_id == user_id,
                CcCallLog.created_at >= window.utc_start_naive,
                CcCallLog.created_at < window.utc_end_naive,
            )
            .options(
                load_only(
                    CcCallLog.id,
                    CcCallLog.tenant_id,
                    CcCallLog.vapi_call_id,
                    CcCallLog.duration,
                    CcCallLog.duration_seconds,
                    CcCallLog.status,
                    CcCallLog.summary,
                    CcCallLog.created_at,
                    CcCallLog.direction,
                    CcCallLog.started_at,
                    CcCallLog.answered_at,
                    CcCallLog.ended_at,
                    CcCallLog.end_reason,
                    CcCallLog.transfer_attempted,
                    CcCallLog.transfer_completed,
                )
            )
            .order_by(CcCallLog.created_at, CcCallLog.id)
        )
        if agent_id is not None:
            calls_stmt = calls_stmt.where(CcCallLog.tenant_id == agent_id)

        raw_calls = (await db.scalars(calls_stmt)).all()
        seen_ids: set[str] = set()

        for call in raw_calls:
            dedup_key = (call.vapi_call_id or call.id or "").strip()
            if dedup_key in seen_ids:
                continue
            seen_ids.add(dedup_key)

            if _is_simulated_call(call):
                simulated_excluded += 1
                continue

            total_calls += 1
            call_billed = _compute_call_billed_minutes(call)
            billed_minutes += call_billed

            secs, is_estimated = _effective_duration_seconds(call)
            if is_estimated:
                estimated_duration_calls += 1
            if secs > 0:
                valid_duration_sum += secs
                valid_duration_count += 1

            outcome = _classify_outcome(call.status)
            outcome_counts[outcome] += 1

            local_day, local_hour = to_local_date_and_hour(call.created_at, window.tz)
            if local_day in daily_outcomes:
                daily_calls[local_day] += 1
                daily_minutes[local_day] += call_billed
                daily_outcomes[local_day][outcome] += 1
            hourly_calls[local_hour] += 1

            if call.started_at is not None:
                started_at_count += 1
                _, start_hour = to_local_date_and_hour(call.started_at, window.tz)
                hourly_started_calls[start_hour] += 1

            if direction_coverage.status != "unavailable" and direction_coverage.is_covered(call.created_at):
                direction = (call.direction or "").strip().lower()
                if direction == "inbound":
                    dir_inbound += 1
                    st_val = (call.status or "").strip().lower()
                    end_r = (call.end_reason or "").lower()
                    if call.answered_at is not None or st_val in {"completed", "booked", "transferred"}:
                        inbound_answered += 1
                    elif st_val in {"missed", "failed", "unanswered"} or any(
                        tok in end_r for tok in ("did-not-answer", "did-not-pick-up", "customer-busy")
                    ):
                        inbound_missed += 1
                    else:
                        inbound_unknown_outcome += 1
                elif direction == "outbound":
                    dir_outbound += 1
                else:
                    dir_unknown += 1

                if call.transfer_attempted is True:
                    transfer_attempted_n += 1
                    if call.transfer_completed is True:
                        transfer_completed_n += 1

            stat = agent_stats.get(call.tenant_id)
            if stat is not None:
                stat["totalCalls"] += 1
                stat["billedMinutes"] += call_billed
                if outcome == "booked":
                    stat["bookedCalls"] += 1
                elif outcome == "transferred":
                    stat["transferredCalls"] += 1
                if secs > 0:
                    stat["validDurationSum"] += secs
                    stat["validDurationCount"] += 1

    # Independent appointment count (no reliable 1:1 per-call link in schema).
    appt_stmt = (
        select(func.count(CcAppointment.id))
        .join(CcTenant, CcAppointment.tenant_id == CcTenant.id)
        .where(
            CcTenant.user_id == user_id,
            CcAppointment.status != "cancelled",
            CcAppointment.created_at >= window.utc_start_naive,
            CcAppointment.created_at < window.utc_end_naive,
        )
    )
    if agent_id is not None:
        appt_stmt = appt_stmt.where(CcAppointment.tenant_id == agent_id)
    appointments_count = int((await db.scalar(appt_stmt)) or 0)

    # Archived usage from deleted agents explains balance vs visible call record differences.
    archived_period_stmt = select(func.coalesce(func.sum(-CcArchivedUsage.minutes), 0)).where(
        CcArchivedUsage.owner == user_id,
        CcArchivedUsage.expires_at.is_(None),
        CcArchivedUsage.minutes < 0,
        CcArchivedUsage.created_at >= window.utc_start_naive,
        CcArchivedUsage.created_at < window.utc_end_naive,
    )
    archived_period_minutes = int((await db.scalar(archived_period_stmt)) or 0)

    archived_total_stmt = select(func.coalesce(func.sum(-CcArchivedUsage.minutes), 0)).where(
        CcArchivedUsage.owner == user_id,
        CcArchivedUsage.expires_at.is_(None),
        CcArchivedUsage.minutes < 0,
    )
    archived_total_minutes = int((await db.scalar(archived_total_stmt)) or 0)

    avg_duration = (
        round(valid_duration_sum / valid_duration_count, 1)
        if valid_duration_count > 0
        else None
    )
    booking_conversion = (
        round(outcome_counts["booked"] / total_calls, 4) if total_calls > 0 else None
    )

    by_agent = []
    for stat in agent_stats.values():
        calls_n = stat["totalCalls"]
        by_agent.append(
            {
                "agentId": stat["agentId"],
                "agentName": stat["agentName"],
                "active": stat["active"],
                "totalCalls": calls_n,
                "billedMinutes": stat["billedMinutes"],
                "bookedCalls": stat["bookedCalls"],
                "transferredCalls": stat["transferredCalls"],
                "bookingConversion": round(stat["bookedCalls"] / calls_n, 4) if calls_n > 0 else None,
                "averageDurationSeconds": (
                    round(stat["validDurationSum"] / stat["validDurationCount"], 1)
                    if stat["validDurationCount"] > 0
                    else None
                ),
            }
        )
    by_agent.sort(key=lambda row: (-row["billedMinutes"], -row["totalCalls"], row["agentName"].lower()))

    daily_series = [
        {
            "date": day,
            "calls": daily_calls.get(day, 0),
            "billedMinutes": daily_minutes.get(day, 0),
            "booked": daily_outcomes[day]["booked"],
            "transferred": daily_outcomes[day]["transferred"],
            "other": daily_outcomes[day]["other"],
            "unknown": daily_outcomes[day]["unknown"],
        }
        for day in window.local_dates
    ]

    use_started_at = direction_coverage.status != "unavailable" and started_at_count > 0 and started_at_count == total_calls
    hourly_activity = [
        {"hour": hour, "calls": (hourly_started_calls if use_started_at else hourly_calls)[hour]}
        for hour in range(24)
    ]

    cov_active = direction_coverage.status != "unavailable"
    classified_inbound = inbound_answered + inbound_missed
    answer_rate = round(inbound_answered / classified_inbound, 4) if (cov_active and classified_inbound > 0) else None
    missed_rate = round(inbound_missed / classified_inbound, 4) if (cov_active and classified_inbound > 0) else None
    transfer_completion_rate = (
        round(transfer_completed_n / transfer_attempted_n, 4)
        if (cov_active and transfer_attempted_n > 0)
        else None
    )

    return {
        "available": True,
        "totalCalls": total_calls,
        "billedMinutes": billed_minutes,
        "averageDurationSeconds": avg_duration,
        "estimatedDurationCalls": estimated_duration_calls,
        "bookedCalls": outcome_counts["booked"],
        "bookingConversion": booking_conversion,
        "transferredCalls": outcome_counts["transferred"],
        "otherOutcomeCalls": outcome_counts["other"],
        "unknownOutcomeCalls": outcome_counts["unknown"],
        "appointmentsCount": appointments_count,
        "appointmentsNote": "Appointment counts are tracked independently because appointment records have no direct per-call link.",
        "simulatedExcludedCount": simulated_excluded,
        "archivedMinutesInPeriod": archived_period_minutes,
        "archivedMinutesTotal": archived_total_minutes,
        "archivedNote": (
            "Shared voice balance includes archived usage from deleted agents whose call records are no longer visible."
            if archived_total_minutes > 0
            else None
        ),
        "timestampBasis": "started_at" if use_started_at else "recorded",
        "outcomes": outcome_counts,
        "daily": daily_series,
        "hourlyActivity": hourly_activity,
        "byAgent": by_agent,
        "agents": agents_options,
        # Milestone 2 coverage-aware direction & transfer metrics
        "inboundCalls": dir_inbound if cov_active else None,
        "outboundCalls": dir_outbound if cov_active else None,
        "unknownDirectionCalls": dir_unknown if cov_active else None,
        "confirmedAnsweredInboundCalls": inbound_answered if cov_active else None,
        "confirmedMissedInboundCalls": inbound_missed if cov_active else None,
        "unknownInboundOutcomeCalls": inbound_unknown_outcome if cov_active else None,
        "answerRate": answer_rate,
        "missedRate": missed_rate,
        "transferAttemptedCalls": transfer_attempted_n if cov_active else None,
        "transferCompletedCalls": transfer_completed_n if cov_active else None,
        "transferCompletionRate": transfer_completion_rate,
        "directionCoverage": direction_coverage.to_detail_dict() if cov_active else None,
    }
