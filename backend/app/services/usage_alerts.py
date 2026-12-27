"""Usage alert preference management, evaluation, atomic state transitions, and email queue processing."""

from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional
import uuid

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.usage_notifications import (
    UsageAlertState,
    UsageNotificationDelivery,
    UsageNotificationPreference,
)
from app.models.user import User, is_email_verified
from app.services.email_delivery import (
    build_low_balance_email,
    is_email_delivery_configured,
    send_smtp_email,
)
from app.services.service_balances import ServiceBalanceSnapshot, read_service_balances

SERVICES = ("voice", "skybeak", "marketplace")

SEVERITY_RANK = {
    "ok": 0,
    "warning": 1,
    "critical": 2,
    "exhausted": 3,
}

# Transient retry schedule: 5 minutes, 30 minutes, 2 hours (then terminal failure).
RETRY_BACKOFF_MINUTES = (5, 30, 120)
ABANDONED_CLAIM_MINUTES = 10

DEFAULT_PREFERENCES: dict[str, dict[str, Any]] = {
    "voice": {
        "dashboard_enabled": True,
        "email_enabled": False,
        "threshold_type": "percent",
        "warning_threshold": 20,
        "critical_threshold": 5,
        "fallback_warning": 50,
        "fallback_critical": 10,
        "unit": "minutes",
        "label": "Call Colleague",
    },
    "skybeak": {
        "dashboard_enabled": True,
        "email_enabled": False,
        "threshold_type": "percent",
        "warning_threshold": 20,
        "critical_threshold": 5,
        "fallback_warning": 10000,
        "fallback_critical": 2000,
        "unit": "tokens",
        "label": "SkyBeak AI",
    },
    "marketplace": {
        "dashboard_enabled": True,
        "email_enabled": False,
        "threshold_type": "absolute",
        "warning_threshold": 1000,  # $10.00 in cents
        "critical_threshold": 200,  # $2.00 in cents
        "fallback_warning": 1000,
        "fallback_critical": 200,
        "unit": "cents",
        "label": "API Marketplace",
    },
}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _format_amount(service: str, amount: int) -> str:
    if service == "marketplace":
        return f"${amount / 100:,.2f}"
    if service == "voice":
        return f"{amount:,} min"
    return f"{amount:,} tokens"


def _format_threshold(service: str, threshold_type: str, value: int, using_fallback: bool) -> str:
    if threshold_type == "percent" and not using_fallback:
        return f"{value}%"
    return _format_amount(service, value)


def _serialize_pref(service: str, row: Optional[UsageNotificationPreference]) -> dict[str, Any]:
    defaults = DEFAULT_PREFERENCES[service]
    if row is None:
        return {
            "service": service,
            "dashboardEnabled": defaults["dashboard_enabled"],
            "emailEnabled": defaults["email_enabled"],
            "thresholdType": defaults["threshold_type"],
            "warningThreshold": defaults["warning_threshold"],
            "criticalThreshold": defaults["critical_threshold"],
            "fallbackWarning": defaults["fallback_warning"],
            "fallbackCritical": defaults["fallback_critical"],
            "unit": defaults["unit"],
        }
    return {
        "service": service,
        "dashboardEnabled": bool(row.dashboard_enabled),
        "emailEnabled": bool(row.email_enabled),
        "thresholdType": row.threshold_type,
        "warningThreshold": int(row.warning_threshold),
        "criticalThreshold": int(row.critical_threshold),
        "fallbackWarning": defaults["fallback_warning"],
        "fallbackCritical": defaults["fallback_critical"],
        "unit": defaults["unit"],
    }


def validate_preference_update(item: dict[str, Any]) -> dict[str, Any]:
    service = str(item.get("service", "")).strip().lower()
    if service not in SERVICES:
        raise HTTPException(status_code=422, detail=f"Invalid service: {service}")

    threshold_type = str(item.get("thresholdType", "")).strip().lower()
    if threshold_type not in ("percent", "absolute"):
        raise HTTPException(status_code=422, detail="Threshold mode must be percent or absolute.")
    if service == "marketplace" and threshold_type != "absolute":
        raise HTTPException(status_code=422, detail="API Marketplace thresholds must use absolute USD cents.")

    warning = item.get("warningThreshold")
    critical = item.get("criticalThreshold")
    if isinstance(warning, bool) or not isinstance(warning, int) or isinstance(critical, bool) or not isinstance(critical, int):
        raise HTTPException(status_code=422, detail="Thresholds must be positive integers.")
    if critical <= 0 or warning <= 0:
        raise HTTPException(status_code=422, detail="Thresholds must be greater than zero.")
    if critical >= warning:
        raise HTTPException(status_code=422, detail="Critical threshold must be below warning threshold.")
    if threshold_type == "percent" and warning > 100:
        raise HTTPException(status_code=422, detail="Percentage thresholds cannot exceed 100%.")

    return {
        "service": service,
        "dashboard_enabled": bool(item.get("dashboardEnabled", True)),
        "email_enabled": bool(item.get("emailEnabled", False)),
        "threshold_type": threshold_type,
        "warning_threshold": warning,
        "critical_threshold": critical,
    }


async def get_user_preferences_map(db: AsyncSession, user_id: str) -> dict[str, dict[str, Any]]:
    rows = (
        await db.scalars(
            select(UsageNotificationPreference).where(UsageNotificationPreference.user_id == user_id)
        )
    ).all()
    by_service = {r.service: r for r in rows}
    return {service: _serialize_pref(service, by_service.get(service)) for service in SERVICES}


async def get_user_preferences_list(db: AsyncSession, user_id: str) -> list[dict[str, Any]]:
    pref_map = await get_user_preferences_map(db, user_id)
    return [pref_map[service] for service in SERVICES]


async def save_user_preferences(
    db: AsyncSession, user_id: str, updates: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    validated = [validate_preference_update(item) for item in updates]
    now = _utcnow()
    for data in validated:
        existing = await db.scalar(
            select(UsageNotificationPreference).where(
                UsageNotificationPreference.user_id == user_id,
                UsageNotificationPreference.service == data["service"],
            )
        )
        if existing is None:
            db.add(
                UsageNotificationPreference(
                    user_id=user_id,
                    service=data["service"],
                    dashboard_enabled=data["dashboard_enabled"],
                    email_enabled=data["email_enabled"],
                    threshold_type=data["threshold_type"],
                    warning_threshold=data["warning_threshold"],
                    critical_threshold=data["critical_threshold"],
                    created_at=now,
                    updated_at=now,
                )
            )
        else:
            existing.dashboard_enabled = data["dashboard_enabled"]
            existing.email_enabled = data["email_enabled"]
            existing.threshold_type = data["threshold_type"]
            existing.warning_threshold = data["warning_threshold"]
            existing.critical_threshold = data["critical_threshold"]
            existing.updated_at = now
    await db.commit()
    return await get_user_preferences_list(db, user_id)


def evaluate_service_alert(
    service: str,
    remaining: Optional[int],
    allocation: Optional[int],
    pref: dict[str, Any],
) -> dict[str, Any]:
    """Pure alert evaluation.

    Rules:
    - remaining is None -> severity 'unknown' (suppresses warning without resetting state).
    - remaining <= 0 -> 'exhausted' (checked first).
    - percentage mode applies only when allocation > 0; otherwise uses absolute fallback.
    - inclusive <= comparisons for critical and warning.
    """
    defaults = DEFAULT_PREFERENCES[service]
    if remaining is None:
        return {
            "service": service,
            "serviceLabel": defaults["label"],
            "severity": "unknown",
            "remaining": None,
            "remainingDisplay": "Unavailable",
            "allocation": allocation,
            "thresholdType": pref["thresholdType"],
            "usingFallback": False,
            "warningThreshold": pref["warningThreshold"],
            "criticalThreshold": pref["criticalThreshold"],
            "triggeredThresholdDisplay": None,
            "unit": defaults["unit"],
            "message": f"{defaults['label']} balance is not configured or temporarily unavailable.",
        }

    use_percent = (
        pref["thresholdType"] == "percent"
        and service != "marketplace"
        and allocation is not None
        and allocation > 0
    )
    using_fallback = pref["thresholdType"] == "percent" and not use_percent

    if use_percent:
        assert allocation is not None
        eff_warning_pct = pref["warningThreshold"]
        eff_critical_pct = pref["criticalThreshold"]
        ratio_pct = (remaining / allocation) * 100.0
        warning_hit = ratio_pct <= eff_warning_pct
        critical_hit = ratio_pct <= eff_critical_pct
        warn_display = f"{eff_warning_pct}%"
        crit_display = f"{eff_critical_pct}%"
        eff_warning = eff_warning_pct
        eff_critical = eff_critical_pct
    else:
        eff_warning = (
            defaults["fallback_warning"] if using_fallback else pref["warningThreshold"]
        )
        eff_critical = (
            defaults["fallback_critical"] if using_fallback else pref["criticalThreshold"]
        )
        warning_hit = remaining <= eff_warning
        critical_hit = remaining <= eff_critical
        warn_display = _format_amount(service, eff_warning)
        crit_display = _format_amount(service, eff_critical)

    remaining_display = _format_amount(service, remaining)

    if remaining <= 0:
        severity = "exhausted"
        triggered_display = _format_amount(service, 0)
        message = f"{defaults['label']} balance is exhausted ({remaining_display})."
    elif critical_hit:
        severity = "critical"
        triggered_display = crit_display
        message = f"{defaults['label']} is critically low: {remaining_display} remaining (threshold {crit_display})."
    elif warning_hit:
        severity = "warning"
        triggered_display = warn_display
        message = f"{defaults['label']} is running low: {remaining_display} remaining (threshold {warn_display})."
    else:
        severity = "ok"
        triggered_display = None
        message = f"{defaults['label']} balance is healthy."

    return {
        "service": service,
        "serviceLabel": defaults["label"],
        "severity": severity,
        "remaining": remaining,
        "remainingDisplay": remaining_display,
        "allocation": allocation,
        "thresholdType": "percent" if use_percent else "absolute",
        "usingFallback": using_fallback,
        "warningThreshold": eff_warning,
        "criticalThreshold": eff_critical,
        "triggeredThresholdDisplay": triggered_display,
        "unit": defaults["unit"],
        "message": message,
    }


def _service_balance_pair(balances: ServiceBalanceSnapshot, service: str) -> tuple[Optional[int], Optional[int]]:
    if service == "voice":
        return balances.minutes, balances.minutes_allocation
    if service == "skybeak":
        return balances.tokens, balances.tokens_allocation
    return balances.prepaid_cents, None


async def evaluate_account_alerts(
    db: AsyncSession,
    user_id: str,
    balances: Optional[ServiceBalanceSnapshot] = None,
) -> list[dict[str, Any]]:
    """Read-only evaluation for dashboard API responses (no email side effects)."""
    snap = balances or await read_service_balances(db, user_id)
    prefs = await get_user_preferences_map(db, user_id)
    alerts: list[dict[str, Any]] = []
    for service in SERVICES:
        pref = prefs[service]
        if not pref["dashboardEnabled"]:
            continue
        remaining, allocation = _service_balance_pair(snap, service)
        evaluated = evaluate_service_alert(service, remaining, allocation, pref)
        if evaluated["severity"] in ("warning", "critical", "exhausted"):
            alerts.append(evaluated)
    alerts.sort(key=lambda item: (-SEVERITY_RANK[item["severity"]], item["service"]))
    return alerts


def _message_id_for(delivery_id: str) -> str:
    return f"<usage-alert-{delivery_id}@codos-console.local>"


async def evaluate_and_enqueue_for_user(
    db: AsyncSession,
    user: User,
    now: Optional[datetime] = None,
) -> int:
    """Atomically update alert states and enqueue at most one delivery per (cycle, severity)."""
    ts = now or _utcnow()
    prefs = await get_user_preferences_map(db, user.id)
    balances = await read_service_balances(db, user.id)
    enqueued = 0
    verified = is_email_verified(user)

    for service in SERVICES:
        pref = prefs[service]
        remaining, allocation = _service_balance_pair(balances, service)
        evaluated = evaluate_service_alert(service, remaining, allocation, pref)
        new_sev = evaluated["severity"]

        # Suppress unknown balances without resetting previous state.
        if new_sev == "unknown":
            continue

        state = await db.scalar(
            select(UsageAlertState)
            .where(UsageAlertState.user_id == user.id, UsageAlertState.service == service)
            .with_for_update()
        )
        if state is None:
            state = UsageAlertState(
                user_id=user.id,
                service=service,
                severity="ok",
                cycle_id=str(uuid.uuid4()),
                evaluated_at=ts,
                transitioned_at=ts,
                updated_at=ts,
            )
            db.add(state)
            await db.flush()

        prev_sev = state.severity
        prev_rank = SEVERITY_RANK.get(prev_sev, 0)
        new_rank = SEVERITY_RANK.get(new_sev, 0)

        state.evaluated_at = ts
        state.updated_at = ts

        if new_rank == 0:
            # Recovery above warning closes the current cycle.
            if prev_rank > 0:
                state.severity = "ok"
                state.transitioned_at = ts
            continue

        should_enqueue = False
        if prev_rank == 0:
            # New cycle started.
            state.cycle_id = str(uuid.uuid4())
            state.severity = new_sev
            state.transitioned_at = ts
            should_enqueue = True
        elif new_rank > prev_rank:
            # Escalation within active cycle: send highest newly reached severity.
            state.severity = new_sev
            state.transitioned_at = ts
            should_enqueue = True
        else:
            # Same severity or partial recovery still below warning: keep high-water mark, no re-alert.
            should_enqueue = False

        if should_enqueue and pref["emailEnabled"] and verified:
            delivery_id = str(uuid.uuid4())
            stmt = (
                pg_insert(UsageNotificationDelivery)
                .values(
                    id=delivery_id,
                    user_id=user.id,
                    service=service,
                    cycle_id=state.cycle_id,
                    severity=new_sev,
                    status="pending",
                    attempts=0,
                    next_retry_at=ts,
                    message_id=_message_id_for(delivery_id),
                    created_at=ts,
                    updated_at=ts,
                )
                .on_conflict_do_nothing(
                    index_elements=["user_id", "service", "cycle_id", "severity"]
                )
            )
            result = await db.execute(stmt)
            if (result.rowcount or 0) > 0:
                enqueued += 1

    await db.commit()
    return enqueued


async def evaluate_and_enqueue_batch(
    db: AsyncSession,
    batch_size: int = 100,
    now: Optional[datetime] = None,
) -> dict[str, int]:
    """Evaluate active accounts that have opted into at least one email alert (or have active alert states)."""
    opted_in_ids = set(
        (
            await db.scalars(
                select(UsageNotificationPreference.user_id)
                .where(UsageNotificationPreference.email_enabled.is_(True))
                .distinct()
            )
        ).all()
    )
    active_state_ids = set(
        (
            await db.scalars(
                select(UsageAlertState.user_id)
                .where(UsageAlertState.severity != "ok")
                .distinct()
            )
        ).all()
    )
    target_ids = sorted(opted_in_ids | active_state_ids)
    processed = 0
    enqueued = 0

    for idx in range(0, len(target_ids), batch_size):
        chunk_ids = target_ids[idx : idx + batch_size]
        users = (
            await db.scalars(
                select(User)
                .where(User.id.in_(chunk_ids), User.account_status == "active")
                .order_by(User.id)
            )
        ).all()
        for user in users:
            processed += 1
            enqueued += await evaluate_and_enqueue_for_user(db, user, now=now)

    return {"evaluatedAccounts": processed, "enqueuedDeliveries": enqueued}


async def process_delivery_queue(
    session_factory,
    smtp_factory: Optional[Callable[..., Any]] = None,
    batch_size: int = 50,
    now: Optional[datetime] = None,
) -> dict[str, int]:
    """Recover abandoned claims, claim pending rows with SKIP LOCKED, recheck state, and send mail."""
    ts = now or _utcnow()
    stats = {"recovered": 0, "sent": 0, "retried": 0, "failed": 0, "cancelled": 0}

    if smtp_factory is None and not is_email_delivery_configured():
        return stats

    # Step 1: Recover abandoned claims.
    stale_cutoff = ts - timedelta(minutes=ABANDONED_CLAIM_MINUTES)
    async with session_factory() as db:
        recovered = await db.execute(
            update(UsageNotificationDelivery)
            .where(
                UsageNotificationDelivery.status == "claimed",
                UsageNotificationDelivery.claimed_at < stale_cutoff,
            )
            .values(status="pending", claimed_at=None, updated_at=ts)
        )
        stats["recovered"] = int(recovered.rowcount or 0)
        await db.commit()

    # Step 2: Claim due rows one by one with row locking so concurrent workers never double-claim.
    for _ in range(batch_size):
        async with session_factory() as db:
            delivery = await db.scalar(
                select(UsageNotificationDelivery)
                .where(
                    UsageNotificationDelivery.status == "pending",
                    UsageNotificationDelivery.next_retry_at <= ts,
                )
                .order_by(UsageNotificationDelivery.next_retry_at, UsageNotificationDelivery.created_at)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
            if delivery is None:
                break
            delivery.status = "claimed"
            delivery.claimed_at = ts
            delivery.updated_at = ts
            delivery_id = delivery.id
            await db.commit()

        # Step 3: Recheck account, opt-in, verification, and current balance severity before sending.
        async with session_factory() as db:
            delivery = await db.get(UsageNotificationDelivery, delivery_id)
            if delivery is None or delivery.status != "claimed":
                continue

            user = await db.get(User, delivery.user_id)
            if user is None or user.account_status != "active":
                delivery.status = "cancelled"
                delivery.failure_reason = "account_inactive"
                delivery.updated_at = ts
                await db.commit()
                stats["cancelled"] += 1
                continue

            if not is_email_verified(user):
                delivery.status = "cancelled"
                delivery.failure_reason = "email_not_verified"
                delivery.updated_at = ts
                await db.commit()
                stats["cancelled"] += 1
                continue

            prefs = await get_user_preferences_map(db, user.id)
            pref = prefs[delivery.service]
            if not pref["emailEnabled"]:
                delivery.status = "cancelled"
                delivery.failure_reason = "email_opted_out"
                delivery.updated_at = ts
                await db.commit()
                stats["cancelled"] += 1
                continue

            balances = await read_service_balances(db, user.id)
            remaining, allocation = _service_balance_pair(balances, delivery.service)
            evaluated = evaluate_service_alert(delivery.service, remaining, allocation, pref)
            live_sev = evaluated["severity"]

            if live_sev == "unknown":
                delivery.status = "cancelled"
                delivery.failure_reason = "balance_unknown"
                delivery.updated_at = ts
                await db.commit()
                stats["cancelled"] += 1
                continue

            if SEVERITY_RANK.get(live_sev, 0) < SEVERITY_RANK.get(delivery.severity, 0):
                delivery.status = "cancelled"
                delivery.failure_reason = "alert_recovered_or_stale"
                delivery.updated_at = ts
                await db.commit()
                stats["cancelled"] += 1
                continue

            payload = build_low_balance_email(
                to_email=user.email,
                service=delivery.service,
                severity=delivery.severity,
                remaining_display=evaluated["remainingDisplay"],
                threshold_display=evaluated["triggeredThresholdDisplay"] or "",
                message_id=delivery.message_id,
            )

        # Send outside open DB transaction.
        result = await send_smtp_email(payload, smtp_factory=smtp_factory)

        async with session_factory() as db:
            delivery = await db.get(UsageNotificationDelivery, delivery_id)
            if delivery is None:
                continue
            delivery.attempts += 1
            delivery.claimed_at = None
            delivery.updated_at = ts

            if result.ok:
                delivery.status = "sent"
                delivery.sent_at = ts
                delivery.failure_reason = None
                stats["sent"] += 1
            elif result.transient and delivery.attempts <= len(RETRY_BACKOFF_MINUTES):
                delay_min = RETRY_BACKOFF_MINUTES[delivery.attempts - 1]
                delivery.status = "pending"
                delivery.next_retry_at = ts + timedelta(minutes=delay_min)
                delivery.failure_reason = (result.reason or "transient_error")[:250]
                stats["retried"] += 1
            else:
                delivery.status = "failed"
                delivery.failure_reason = (result.reason or "delivery_failed")[:250]
                stats["failed"] += 1
            await db.commit()

    return stats
