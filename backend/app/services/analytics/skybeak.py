"""Customer-scoped SkyBeak AI analytics (Milestone 1)."""

from collections import defaultdict
from typing import Any

from fastapi import HTTPException
from sqlalchemy import Date, cast, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.skybeak import ConfiguredModel, SkyBeakFailureLog, UsageLog
from app.services.analytics.coverage import read_metric_coverage
from app.services.analytics.date_ranges import DateWindow


async def build_skybeak_analytics(
    db: AsyncSession,
    user_id: str,
    window: DateWindow,
    model_id: str | None = None,
    channel: str | None = None,
) -> dict[str, Any]:
    effective_channel = (channel or "all").strip().lower()
    if effective_channel not in {"all", "web_chat", "external_api"}:
        raise HTTPException(status_code=422, detail="Invalid channel filter.")

    owned_models = (
        await db.execute(
            select(ConfiguredModel.id, ConfiguredModel.name, ConfiguredModel.status)
            .where(ConfiguredModel.user_id == user_id)
            .order_by(ConfiguredModel.name, ConfiguredModel.id)
        )
    ).all()
    model_names: dict[str, str] = {row.id: row.name for row in owned_models}
    owned_ids = set(model_names.keys())

    # Identify attributable deleted models referenced in this customer's UsageLog.
    used_model_ids = (
        await db.scalars(
            select(UsageLog.configured_model_id)
            .where(UsageLog.user_id == user_id)
            .distinct()
        )
    ).all()
    for used_id in used_model_ids:
        if used_id and used_id not in model_names:
            model_names[used_id] = f"Deleted model ({used_id[:8]})"

    if model_id is not None and model_id not in model_names:
        raise HTTPException(status_code=404, detail="Configured model not found.")

    models_options = [
        {
            "id": mid,
            "name": mname,
            "isDeleted": mid not in owned_ids,
        }
        for mid, mname in sorted(model_names.items(), key=lambda item: (item[0] not in owned_ids, item[1].lower()))
    ]

    filters = [
        UsageLog.user_id == user_id,
        UsageLog.created_at >= window.utc_start_naive,
        UsageLog.created_at < window.utc_end_naive,
    ]
    if model_id is not None:
        filters.append(UsageLog.configured_model_id == model_id)
    if effective_channel != "all":
        filters.append(UsageLog.channel == effective_channel)

    local_day_expr = cast(
        func.timezone(
            window.timezone_name,
            func.timezone("UTC", UsageLog.created_at),
        ),
        Date,
    )

    daily_rows = (
        await db.execute(
            select(
                local_day_expr.label("day"),
                func.count(UsageLog.id).label("requests"),
                func.coalesce(func.sum(UsageLog.prompt_tokens), 0).label("input_tokens"),
                func.coalesce(func.sum(UsageLog.completion_tokens), 0).label("output_tokens"),
                func.avg(UsageLog.latency_ms).filter(UsageLog.latency_ms >= 0).label("avg_latency"),
            )
            .where(*filters)
            .group_by(local_day_expr)
            .order_by(local_day_expr)
        )
    ).all()

    daily_map: dict[str, dict[str, Any]] = {}
    for row in daily_rows:
        day_key = row.day.isoformat() if hasattr(row.day, "isoformat") else str(row.day)
        inp = int(row.input_tokens or 0)
        out = int(row.output_tokens or 0)
        daily_map[day_key] = {
            "requests": int(row.requests or 0),
            "inputTokens": inp,
            "outputTokens": out,
            "totalTokens": inp + out,
            "averageLatencyMs": round(float(row.avg_latency), 1) if row.avg_latency is not None else None,
        }

    model_rows = (
        await db.execute(
            select(
                UsageLog.configured_model_id.label("model_id"),
                func.count(UsageLog.id).label("requests"),
                func.coalesce(func.sum(UsageLog.prompt_tokens), 0).label("input_tokens"),
                func.coalesce(func.sum(UsageLog.completion_tokens), 0).label("output_tokens"),
                func.avg(UsageLog.latency_ms).filter(UsageLog.latency_ms >= 0).label("avg_latency"),
            )
            .where(*filters)
            .group_by(UsageLog.configured_model_id)
        )
    ).all()

    by_model = []
    seen_models: set[str] = set()
    for row in model_rows:
        mid = row.model_id
        seen_models.add(mid)
        inp = int(row.input_tokens or 0)
        out = int(row.output_tokens or 0)
        by_model.append(
            {
                "modelId": mid,
                "modelName": model_names.get(mid, f"Deleted model ({mid[:8]})"),
                "isDeleted": mid not in owned_ids,
                "requests": int(row.requests or 0),
                "inputTokens": inp,
                "outputTokens": out,
                "totalTokens": inp + out,
                "averageLatencyMs": round(float(row.avg_latency), 1) if row.avg_latency is not None else None,
                "failedRequests": None,
                "successRate": None,
            }
        )

    # Include owned models with zero requests when unfiltered.
    if model_id is None:
        for oid in owned_ids:
            if oid not in seen_models:
                by_model.append(
                    {
                        "modelId": oid,
                        "modelName": model_names[oid],
                        "isDeleted": False,
                        "requests": 0,
                        "inputTokens": 0,
                        "outputTokens": 0,
                        "totalTokens": 0,
                        "averageLatencyMs": None,
                        "failedRequests": None,
                        "successRate": None,
                    }
                )

    by_model.sort(key=lambda item: (-item["totalTokens"], -item["requests"], item["modelName"].lower()))

    totals_row = (
        await db.execute(
            select(
                func.count(UsageLog.id),
                func.coalesce(func.sum(UsageLog.prompt_tokens), 0),
                func.coalesce(func.sum(UsageLog.completion_tokens), 0),
                func.avg(UsageLog.latency_ms).filter(UsageLog.latency_ms >= 0),
            ).where(*filters)
        )
    ).one()

    total_requests = int(totals_row[0] or 0)
    input_tokens = int(totals_row[1] or 0)
    output_tokens = int(totals_row[2] or 0)
    avg_latency_ms = round(float(totals_row[3]), 1) if totals_row[3] is not None else None

    daily_series = []
    for day in window.local_dates:
        entry = daily_map.get(day)
        daily_series.append(
            {
                "date": day,
                "requests": entry["requests"] if entry else 0,
                "inputTokens": entry["inputTokens"] if entry else 0,
                "outputTokens": entry["outputTokens"] if entry else 0,
                "totalTokens": entry["totalTokens"] if entry else 0,
                "averageLatencyMs": entry["averageLatencyMs"] if entry else None,
                "failedRequests": None,
                "successRate": None,
            }
        )

    failure_coverage = await read_metric_coverage(db, "skybeak_failures", window)
    failed_requests: int | None = None
    success_rate: float | None = None
    failure_categories: dict[str, int] | None = None
    failure_note: str | None = (
        "Existing chat logging primarily records successful responses. Failure and success-rate metrics are awaiting enhanced tracking."
    )

    if failure_coverage.status != "unavailable" and failure_coverage.covered_start_naive is not None:
        try:
            async with db.begin_nested():
                fail_filters = [
                    SkyBeakFailureLog.user_id == user_id,
                    SkyBeakFailureLog.created_at >= failure_coverage.covered_start_naive,
                    SkyBeakFailureLog.created_at < failure_coverage.covered_end_naive,
                ]
                if model_id is not None:
                    fail_filters.append(SkyBeakFailureLog.configured_model_id == model_id)
                if effective_channel != "all":
                    fail_filters.append(SkyBeakFailureLog.channel == effective_channel)

                # Load covered rows so known_gaps and request_id deduplication match numerator and denominator identically.
                cov_success_rows = (
                    await db.execute(
                        select(
                            UsageLog.id,
                            UsageLog.request_id,
                            UsageLog.configured_model_id,
                            UsageLog.created_at,
                        ).where(
                            *filters,
                            UsageLog.created_at >= failure_coverage.covered_start_naive,
                            UsageLog.created_at < failure_coverage.covered_end_naive,
                        )
                    )
                ).all()
                cov_failure_rows = (
                    await db.execute(
                        select(
                            SkyBeakFailureLog.id,
                            SkyBeakFailureLog.request_id,
                            SkyBeakFailureLog.configured_model_id,
                            SkyBeakFailureLog.error_category,
                            SkyBeakFailureLog.created_at,
                        ).where(*fail_filters)
                    )
                ).all()

                success_req_ids = {r.request_id for r in cov_success_rows if r.request_id}
                cov_success_by_day: dict[str, int] = defaultdict(int)
                cov_fail_by_day: dict[str, int] = defaultdict(int)
                cov_success_by_model: dict[str, int] = defaultdict(int)
                cov_fail_by_model: dict[str, int] = defaultdict(int)
                cats: dict[str, int] = defaultdict(int)
                cov_success_total = 0
                cov_fail_total = 0

                from app.services.analytics.date_ranges import to_local_date_and_hour

                for row in cov_success_rows:
                    if not failure_coverage.is_covered(row.created_at):
                        continue
                    cov_success_total += 1
                    day_key, _ = to_local_date_and_hour(row.created_at, window.tz)
                    cov_success_by_day[day_key] += 1
                    cov_success_by_model[row.configured_model_id] += 1

                for row in cov_failure_rows:
                    if not failure_coverage.is_covered(row.created_at):
                        continue
                    if row.request_id in success_req_ids:
                        continue
                    cov_fail_total += 1
                    cats[row.error_category] += 1
                    day_key, _ = to_local_date_and_hour(row.created_at, window.tz)
                    cov_fail_by_day[day_key] += 1
                    if row.configured_model_id:
                        cov_fail_by_model[row.configured_model_id] += 1

                failed_requests = cov_fail_total
                failure_categories = dict(sorted(cats.items(), key=lambda x: (-x[1], x[0])))
                denom = cov_success_total + cov_fail_total
                success_rate = round(cov_success_total / denom, 4) if denom > 0 else None

                for d_item in daily_series:
                    dk = d_item["date"]
                    if dk in cov_success_by_day or dk in cov_fail_by_day:
                        s_n = cov_success_by_day.get(dk, 0)
                        f_n = cov_fail_by_day.get(dk, 0)
                        d_item["failedRequests"] = f_n
                        d_item["successRate"] = round(s_n / (s_n + f_n), 4) if (s_n + f_n) > 0 else None

                for m_item in by_model:
                    mid = m_item["modelId"]
                    s_n = cov_success_by_model.get(mid, 0)
                    f_n = cov_fail_by_model.get(mid, 0)
                    m_item["failedRequests"] = f_n
                    m_item["successRate"] = round(s_n / (s_n + f_n), 4) if (s_n + f_n) > 0 else None

                if failure_coverage.status == "partial":
                    failure_note = (
                        f"Failure and success-rate tracking covers {failure_coverage.covered_start_date} "
                        f"to {failure_coverage.covered_end_date}. Earlier uncovered dates are excluded from rates."
                    )
                else:
                    failure_note = None
        except Exception:
            failed_requests = None
            success_rate = None
            failure_categories = None

    return {
        "available": True,
        "recordedRequests": total_requests,
        "inputTokens": input_tokens,
        "outputTokens": output_tokens,
        "totalTokens": input_tokens + output_tokens,
        "averageLatencyMs": avg_latency_ms,
        "latencyLabel": "Average end-to-end latency",
        "failedRequests": failed_requests,
        "successRate": success_rate,
        "failureCategories": failure_categories,
        "failureCoverage": failure_coverage.to_detail_dict() if failure_coverage.status != "unavailable" else None,
        "failureNote": failure_note,
        "daily": daily_series,
        "byModel": by_model,
        "models": models_options,
        "channel": effective_channel,
    }
