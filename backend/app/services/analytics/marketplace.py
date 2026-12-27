"""Customer-scoped API Marketplace analytics (Milestone 1).

Buyer ownership is established strictly via:
  GatewayUsageLog.customer_key_id -> ApiKey.id -> ApiKey.user_id == user_id
including revoked keys. developer_id identifies the seller and is never used for buyer scope.
Settled consumption is read from ops_events where action = 'usage' and service = 'marketplace'.
"""

from collections import defaultdict
from typing import Any

from fastapi import HTTPException
from sqlalchemy import Date, case, cast, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.marketplace import GatewayRejectionLog, GatewayUsageLog, MarketplaceProduct
from app.models.skybeak import ApiKey
from app.services.analytics.coverage import read_metric_coverage
from app.services.analytics.date_ranges import DateWindow


async def _read_settled_credits(
    db: AsyncSession,
    user_id: str,
    window: DateWindow,
    selected_product_id: str | None,
) -> dict[str, Any]:
    """Read settled marketplace usage events in integer cents with isolated savepoint."""
    try:
        async with db.begin_nested():
            # Attribute settled usage event -> optional reserve event (reason holds slug).
            sql = text(
                """
                SELECT
                    (u.created_at AT TIME ZONE :tz)::date AS day,
                    mp.id AS product_id,
                    mp.name AS product_name,
                    COALESCE(SUM(u.cents), 0) AS cents
                FROM ops_events u
                LEFT JOIN ops_events res ON res.id = u.related
                LEFT JOIN marketplace_products mp ON mp.slug = COALESCE(u.reason, res.reason)
                WHERE u.customer = :uid
                  AND u.service = 'marketplace'
                  AND u.action = 'usage'
                  AND u.created_at >= :start_dt
                  AND u.created_at < :end_dt
                GROUP BY 1, 2, 3
                """
            )
            rows = (
                await db.execute(
                    sql,
                    {
                        "tz": window.timezone_name,
                        "uid": user_id,
                        "start_dt": window.utc_start_aware,
                        "end_dt": window.utc_end_aware,
                    },
                )
            ).mappings().all()
    except Exception:
        return {
            "ledgerAvailable": False,
            "consumedCents": None,
            "unattributedConsumedCents": None,
            "dailyCents": {},
            "productCents": {},
            "ledgerProducts": {},
        }

    daily_cents: dict[str, int] = defaultdict(int)
    product_cents: dict[str, int] = defaultdict(int)
    ledger_products: dict[str, str] = {}
    total_attributed = 0
    unattributed = 0

    for row in rows:
        cents = int(row["cents"] or 0)
        pid = row["product_id"]
        pname = row["product_name"]
        day_key = row["day"].isoformat() if hasattr(row["day"], "isoformat") else str(row["day"])
        if pid:
            ledger_products[pid] = pname or f"Product ({pid[:8]})"
            product_cents[pid] += cents
            if selected_product_id is None or selected_product_id == pid:
                total_attributed += cents
                daily_cents[day_key] += cents
        else:
            unattributed += cents
            if selected_product_id is None:
                daily_cents[day_key] += cents

    if selected_product_id is not None:
        consumed_cents = product_cents.get(selected_product_id, 0)
    else:
        consumed_cents = total_attributed + unattributed

    return {
        "ledgerAvailable": True,
        "consumedCents": consumed_cents,
        "unattributedConsumedCents": unattributed,
        "dailyCents": dict(daily_cents),
        "productCents": dict(product_cents),
        "ledgerProducts": ledger_products,
    }


async def build_marketplace_analytics(
    db: AsyncSession,
    user_id: str,
    window: DateWindow,
    product_id: str | None = None,
) -> dict[str, Any]:
    # Discover attributable products for this buyer across all time (including revoked keys).
    used_products_rows = (
        await db.execute(
            select(
                GatewayUsageLog.product_id,
                MarketplaceProduct.name,
            )
            .join(ApiKey, GatewayUsageLog.customer_key_id == ApiKey.id)
            .outerjoin(MarketplaceProduct, GatewayUsageLog.product_id == MarketplaceProduct.id)
            .where(ApiKey.user_id == user_id)
            .distinct()
        )
    ).all()

    product_names: dict[str, str] = {
        row[0]: (row[1] or f"Product ({row[0][:8]})")
        for row in used_products_rows
        if row[0]
    }

    ledger = await _read_settled_credits(db, user_id, window, product_id)
    for pid, pname in ledger["ledgerProducts"].items():
        if pid not in product_names:
            product_names[pid] = pname

    if product_id is not None and product_id not in product_names:
        raise HTTPException(status_code=404, detail="API product not found.")

    products_options = [
        {"id": pid, "name": pname}
        for pid, pname in sorted(product_names.items(), key=lambda item: item[1].lower())
    ]

    filters = [
        ApiKey.user_id == user_id,
        GatewayUsageLog.created_at >= window.utc_start_naive,
        GatewayUsageLog.created_at < window.utc_end_naive,
    ]
    if product_id is not None:
        filters.append(GatewayUsageLog.product_id == product_id)

    is_2xx = case((GatewayUsageLog.status_code.between(200, 299), 1), else_=0)
    is_4xx = case((GatewayUsageLog.status_code.between(400, 499), 1), else_=0)
    is_5xx = case((GatewayUsageLog.status_code.between(500, 599), 1), else_=0)
    is_other = case(
        (
            ~(
                GatewayUsageLog.status_code.between(200, 299)
                | GatewayUsageLog.status_code.between(400, 499)
                | GatewayUsageLog.status_code.between(500, 599)
            ),
            1,
        ),
        else_=0,
    )
    is_429 = case((GatewayUsageLog.status_code == 429, 1), else_=0)

    local_day_expr = cast(
        func.timezone(
            window.timezone_name,
            func.timezone("UTC", GatewayUsageLog.created_at),
        ),
        Date,
    )

    daily_rows = (
        await db.execute(
            select(
                local_day_expr.label("day"),
                func.count(GatewayUsageLog.id).label("requests"),
                func.coalesce(func.sum(is_2xx), 0).label("success_2xx"),
                func.coalesce(func.sum(is_4xx), 0).label("error_4xx"),
                func.coalesce(func.sum(is_5xx), 0).label("error_5xx"),
                func.coalesce(func.sum(is_other), 0).label("other_status"),
                func.avg(GatewayUsageLog.latency_ms).filter(GatewayUsageLog.latency_ms >= 0).label("avg_latency"),
            )
            .join(ApiKey, GatewayUsageLog.customer_key_id == ApiKey.id)
            .where(*filters)
            .group_by(local_day_expr)
            .order_by(local_day_expr)
        )
    ).all()

    daily_map: dict[str, dict[str, Any]] = {}
    for row in daily_rows:
        day_key = row.day.isoformat() if hasattr(row.day, "isoformat") else str(row.day)
        daily_map[day_key] = {
            "requests": int(row.requests or 0),
            "successfulRequests": int(row.success_2xx or 0),
            "clientErrorRequests": int(row.error_4xx or 0),
            "serverErrorRequests": int(row.error_5xx or 0),
            "otherStatusRequests": int(row.other_status or 0),
            "averageLatencyMs": round(float(row.avg_latency), 1) if row.avg_latency is not None else None,
        }

    product_rows = (
        await db.execute(
            select(
                GatewayUsageLog.product_id.label("product_id"),
                MarketplaceProduct.name.label("product_name"),
                func.count(GatewayUsageLog.id).label("requests"),
                func.coalesce(func.sum(is_2xx), 0).label("success_2xx"),
                func.coalesce(func.sum(is_4xx), 0).label("error_4xx"),
                func.coalesce(func.sum(is_5xx), 0).label("error_5xx"),
                func.coalesce(func.sum(is_other), 0).label("other_status"),
                func.avg(GatewayUsageLog.latency_ms).filter(GatewayUsageLog.latency_ms >= 0).label("avg_latency"),
            )
            .join(ApiKey, GatewayUsageLog.customer_key_id == ApiKey.id)
            .outerjoin(MarketplaceProduct, GatewayUsageLog.product_id == MarketplaceProduct.id)
            .where(*filters)
            .group_by(GatewayUsageLog.product_id, MarketplaceProduct.name)
        )
    ).all()

    by_product = []
    seen_pids: set[str] = set()
    for row in product_rows:
        pid = row.product_id
        seen_pids.add(pid)
        reqs = int(row.requests or 0)
        succ = int(row.success_2xx or 0)
        c_err = int(row.error_4xx or 0)
        s_err = int(row.error_5xx or 0)
        oth = int(row.other_status or 0)
        by_product.append(
            {
                "productId": pid,
                "productName": row.product_name or product_names.get(pid, f"Product ({pid[:8]})"),
                "requests": reqs,
                "successfulRequests": succ,
                "clientErrorRequests": c_err,
                "serverErrorRequests": s_err,
                "failedRequests": c_err + s_err,
                "otherStatusRequests": oth,
                "successRate": round(succ / reqs, 4) if reqs > 0 else None,
                "averageLatencyMs": round(float(row.avg_latency), 1) if row.avg_latency is not None else None,
                "consumedCents": (
                    ledger["productCents"].get(pid, 0) if ledger["ledgerAvailable"] else None
                ),
            }
        )

    # Include products that only have settled ledger charges in this window.
    if ledger["ledgerAvailable"]:
        for pid, cents in ledger["productCents"].items():
            if pid not in seen_pids and (product_id is None or product_id == pid):
                by_product.append(
                    {
                        "productId": pid,
                        "productName": product_names.get(pid, f"Product ({pid[:8]})"),
                        "requests": 0,
                        "successfulRequests": 0,
                        "clientErrorRequests": 0,
                        "serverErrorRequests": 0,
                        "failedRequests": 0,
                        "otherStatusRequests": 0,
                        "successRate": None,
                        "averageLatencyMs": None,
                        "consumedCents": cents,
                    }
                )

    by_product.sort(key=lambda item: (-item["requests"], -(item["consumedCents"] or 0), item["productName"].lower()))

    totals_row = (
        await db.execute(
            select(
                func.count(GatewayUsageLog.id),
                func.coalesce(func.sum(is_2xx), 0),
                func.coalesce(func.sum(is_4xx), 0),
                func.coalesce(func.sum(is_5xx), 0),
                func.coalesce(func.sum(is_other), 0),
                func.coalesce(func.sum(is_429), 0),
                func.avg(GatewayUsageLog.latency_ms).filter(GatewayUsageLog.latency_ms >= 0),
            )
            .join(ApiKey, GatewayUsageLog.customer_key_id == ApiKey.id)
            .where(*filters)
        )
    ).one()

    total_reqs = int(totals_row[0] or 0)
    succ_reqs = int(totals_row[1] or 0)
    err_4xx = int(totals_row[2] or 0)
    err_5xx = int(totals_row[3] or 0)
    other_reqs = int(totals_row[4] or 0)
    upstream_429 = int(totals_row[5] or 0)
    avg_latency_ms = round(float(totals_row[6]), 1) if totals_row[6] is not None else None

    daily_series = []
    for day in window.local_dates:
        entry = daily_map.get(day)
        daily_series.append(
            {
                "date": day,
                "requests": entry["requests"] if entry else 0,
                "successfulRequests": entry["successfulRequests"] if entry else 0,
                "clientErrorRequests": entry["clientErrorRequests"] if entry else 0,
                "serverErrorRequests": entry["serverErrorRequests"] if entry else 0,
                "otherStatusRequests": entry["otherStatusRequests"] if entry else 0,
                "averageLatencyMs": entry["averageLatencyMs"] if entry else None,
                "consumedCents": (
                    ledger["dailyCents"].get(day, 0) if ledger["ledgerAvailable"] else None
                ),
            }
        )

    rejection_coverage = await read_metric_coverage(db, "gateway_rejections", window)
    rejections_total: int | None = None
    rejections_by_cat: dict[str, int] | None = None

    if rejection_coverage.status != "unavailable" and rejection_coverage.covered_start_naive is not None:
        try:
            async with db.begin_nested():
                rej_filters = [
                    GatewayRejectionLog.user_id == user_id,
                    GatewayRejectionLog.created_at >= rejection_coverage.covered_start_naive,
                    GatewayRejectionLog.created_at < rejection_coverage.covered_end_naive,
                ]
                if product_id is not None:
                    rej_filters.append(GatewayRejectionLog.product_id == product_id)

                rej_rows = (
                    await db.execute(
                        select(
                            GatewayRejectionLog.request_id,
                            GatewayRejectionLog.rejection_category,
                            GatewayRejectionLog.created_at,
                        ).where(*rej_filters)
                    )
                ).all()

                # Deduplicate against proxied GatewayUsageLog rows sharing request_id.
                proxied_req_ids = set(
                    (
                        await db.scalars(
                            select(GatewayUsageLog.request_id)
                            .join(ApiKey, GatewayUsageLog.customer_key_id == ApiKey.id)
                            .where(
                                ApiKey.user_id == user_id,
                                GatewayUsageLog.request_id.is_not(None),
                                GatewayUsageLog.created_at >= rejection_coverage.covered_start_naive,
                                GatewayUsageLog.created_at < rejection_coverage.covered_end_naive,
                            )
                        )
                    ).all()
                )

                cats: dict[str, int] = defaultdict(int)
                rej_n = 0
                for row in rej_rows:
                    if not rejection_coverage.is_covered(row.created_at):
                        continue
                    if row.request_id in proxied_req_ids:
                        continue
                    rej_n += 1
                    cats[row.rejection_category] += 1

                rejections_total = rej_n
                rejections_by_cat = dict(sorted(cats.items(), key=lambda x: (-x[1], x[0])))
        except Exception:
            rejections_total = None
            rejections_by_cat = None

    return {
        "available": True,
        "ledgerAvailable": ledger["ledgerAvailable"],
        "recordedRequests": total_reqs,
        "successfulRequests": succ_reqs,
        "clientErrorRequests": err_4xx,
        "serverErrorRequests": err_5xx,
        "failedRequests": err_4xx + err_5xx,
        "otherStatusRequests": other_reqs,
        "upstream429Requests": upstream_429,
        "successRate": round(succ_reqs / total_reqs, 4) if total_reqs > 0 else None,
        "averageLatencyMs": avg_latency_ms,
        "consumedCents": ledger["consumedCents"],
        "unattributedConsumedCents": ledger["unattributedConsumedCents"],
        "unattributedNote": (
            "Some settled credits could not be matched to a specific product and are shown at account level."
            if ledger["ledgerAvailable"] and (ledger["unattributedConsumedCents"] or 0) > 0
            else None
        ),
        "daily": daily_series,
        "byProduct": by_product,
        "products": products_options,
        # Milestone 2 coverage-aware local gateway rejections (distinct from upstream 429s)
        "gatewayRejectionsTotal": rejections_total,
        "rejectionsByCategory": rejections_by_cat,
        "rejectionCoverage": rejection_coverage.to_detail_dict() if rejection_coverage.status != "unavailable" else None,
    }
