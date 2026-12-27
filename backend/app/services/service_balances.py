"""Shared authoritative service balance reader for balances API, analytics, and alert workers."""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select

from app.api.v1.voice_common import _get_tenant_monthly_credit_state
from app.models.call_colleague import CcTenant
from app.models.skybeak import UsageLog
from app.models.user import ServiceBalance


@dataclass
class ServiceBalanceSnapshot:
    snapshot_at: str
    tokens: int | None = None
    tokens_allocation: int | None = None
    tokens_as_of: str | None = None
    minutes: int | None = None
    minutes_allocation: int | None = None
    minutes_used_in_cycle: int | None = None
    minutes_plan_limit: int | None = None
    minutes_recharge_remaining: int | None = None
    minutes_cycle_start: str | None = None
    prepaid_cents: int | None = None
    availability: dict[str, bool] = field(
        default_factory=lambda: {"voice": True, "skybeak": True, "marketplace": True}
    )

    def as_simple_dict(self) -> dict[str, int | None]:
        return {
            "tokens": self.tokens,
            "minutes": self.minutes,
            "prepaidCents": self.prepaid_cents,
        }


async def _read_service_balance_row(db: Any, user_id: str) -> tuple[ServiceBalance | None, int | None, bool]:
    """Reads SkyBeak token balance and Marketplace prepaid cents."""
    if hasattr(db, "begin_nested"):
        try:
            async with db.begin_nested():
                balance = await db.get(ServiceBalance, user_id)
                tokens = None
                if balance and balance.opening_tokens is not None:
                    used = await db.scalar(
                        select(func.sum(UsageLog.prompt_tokens + UsageLog.completion_tokens)).where(
                            UsageLog.user_id == user_id,
                            UsageLog.created_at >= balance.tokens_as_of,
                            UsageLog.status_code.between(200, 299),
                        )
                    )
                    tokens = max(0, int(balance.opening_tokens) - int(used or 0))
                return balance, tokens, True
        except Exception:
            return None, None, False

    # Minimal adapter path (used by unit tests with sync SQLite stub).
    balance = await db.get(ServiceBalance, user_id)
    tokens = None
    if balance and balance.opening_tokens is not None:
        used = await db.scalar(
            select(func.sum(UsageLog.prompt_tokens + UsageLog.completion_tokens)).where(
                UsageLog.user_id == user_id,
                UsageLog.created_at >= balance.tokens_as_of,
                UsageLog.status_code.between(200, 299),
            )
        )
        tokens = max(0, int(balance.opening_tokens) - int(used or 0))
    return balance, tokens, True


async def _read_voice_balance(db: Any, user_id: str) -> tuple[dict[str, Any] | None, bool]:
    """Reads the shared voice quota for the earliest owned CcTenant (never multiplied by agent count)."""
    stmt = (
        select(CcTenant)
        .where(CcTenant.user_id == user_id)
        .order_by(CcTenant.created_at, CcTenant.id)
        .limit(1)
    )
    if hasattr(db, "begin_nested"):
        try:
            async with db.begin_nested():
                tenant = await db.scalar(stmt)
                voice = await _get_tenant_monthly_credit_state(db, tenant) if tenant else None
                return voice, True
        except Exception:
            return None, False

    tenant = await db.scalar(stmt)
    voice = await _get_tenant_monthly_credit_state(db, tenant) if tenant else None
    return voice, True


async def read_service_balances(db: Any, user_id: str) -> ServiceBalanceSnapshot:
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    balance, tokens, ledger_ok = await _read_service_balance_row(db, user_id)
    voice, voice_ok = await _read_voice_balance(db, user_id)

    tokens_allocation = None
    tokens_as_of = None
    prepaid_cents = None
    if balance is not None:
        if balance.opening_tokens is not None and int(balance.opening_tokens) > 0:
            tokens_allocation = int(balance.opening_tokens)
        if balance.tokens_as_of is not None:
            as_of = balance.tokens_as_of
            if as_of.tzinfo is None:
                tokens_as_of = as_of.isoformat() + "Z"
            else:
                tokens_as_of = as_of.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        if balance.prepaid_cents is not None:
            prepaid_cents = int(balance.prepaid_cents)

    minutes = None
    minutes_allocation = None
    minutes_used = None
    minutes_plan = None
    minutes_recharge = None
    minutes_cycle_start = None
    if voice is not None:
        minutes = int(voice["remainingMinutes"])
        effective_limit = int(voice["effectiveLimitMinutes"])
        minutes_allocation = effective_limit if effective_limit > 0 else None
        minutes_used = int(voice["usedMinutes"])
        minutes_plan = int(voice["planLimitMinutes"])
        minutes_recharge = int(voice["rechargeMinutesBalance"])
        minutes_cycle_start = voice.get("cycleStart")

    return ServiceBalanceSnapshot(
        snapshot_at=now_iso,
        tokens=tokens,
        tokens_allocation=tokens_allocation,
        tokens_as_of=tokens_as_of,
        minutes=minutes,
        minutes_allocation=minutes_allocation,
        minutes_used_in_cycle=minutes_used,
        minutes_plan_limit=minutes_plan,
        minutes_recharge_remaining=minutes_recharge,
        minutes_cycle_start=minutes_cycle_start,
        prepaid_cents=prepaid_cents,
        availability={
            "voice": voice_ok,
            "skybeak": ledger_ok,
            "marketplace": ledger_ok,
        },
    )
