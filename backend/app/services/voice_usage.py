"""Replay immutable call and recharge records in UTC order across an account."""
import calendar
from datetime import datetime
import math
import re
from typing import Optional

from app.models.call_colleague import CcArchivedUsage, CcCallLog


def _parse_duration_seconds_from_label(raw: Optional[str]) -> int:
    if not raw:
        return 60
    trimmed = raw.strip().lower()
    colon_match = re.match(r"^(\d+):(\d{1,2})$", trimmed)
    if colon_match:
        return int(colon_match.group(1)) * 60 + int(colon_match.group(2))
    min_match = re.search(r"(\d+)\s*m", trimmed)
    sec_match = re.search(r"(\d+)\s*s", trimmed)
    if min_match or sec_match:
        mins = int(min_match.group(1)) if min_match else 0
        secs = int(sec_match.group(1)) if sec_match else 0
        return max(1, mins * 60 + secs)
    return 60


def _is_simulated_call(c: CcCallLog) -> bool:
    vapi_id = str(getattr(c, "vapi_call_id", "") or getattr(c, "id", "") or "")
    summary = str(getattr(c, "summary", "") or "")
    return re.fullmatch(r"call_\d{13}", vapi_id) is not None or summary.startswith("Live simulated call:")


def _compute_call_billed_minutes(c: CcCallLog) -> int:
    if _is_simulated_call(c) or c.status in {"missed", "failed", "unanswered"}:
        return 0
    seconds = c.duration_seconds
    if seconds is None or (seconds == 60 and c.duration):
        seconds = _parse_duration_seconds_from_label(c.duration)
    return max(0, math.ceil(seconds / 60))


def cycle_start(anchor: datetime, now: datetime) -> datetime:
    def anniversary(year, month):
        day = min(anchor.day, calendar.monthrange(year, month)[1])
        return anchor.replace(year=year, month=month, day=day)
    current = anniversary(now.year, now.month)
    if current <= now:
        return current
    return anniversary(now.year - int(now.month == 1), now.month - 1 or 12)


def account_balance(anchor, now, limit, calls, packs):
    start = cycle_start(anchor, now)
    available = {p.id: p.minutes for p in packs}
    ordered = sorted(packs, key=lambda p: (p.expires_at, p.id))
    usage = {}
    consumed = 0
    for call in sorted(calls, key=lambda c: (c.created_at, c.id)):
        if call.created_at > now:
            continue
        minutes = -call.minutes if isinstance(call, CcArchivedUsage) else _compute_call_billed_minutes(call)
        period = cycle_start(anchor, call.created_at)
        before = usage.get(period, 0)
        usage[period] = before + minutes
        extra = minutes - min(minutes, max(0, limit - before))
        if not extra:
            continue
        for pack in ordered:
            if pack.created_at <= call.created_at < pack.expires_at:
                debit = min(extra, available[pack.id])
                available[pack.id] -= debit
                extra -= debit
                if period == start:
                    consumed += debit
                if not extra:
                    break
    unused = sum(available[p.id] for p in packs if p.created_at <= now < p.expires_at)
    used = usage.get(start, 0)
    remaining = max(0, limit - used) + unused
    return {
        "cycleStart": start.isoformat() + "Z",
        "usedMinutes": used,
        "planLimitMinutes": limit,
        "rechargeMinutesBalance": unused,
        "effectiveLimitMinutes": limit + consumed + unused,
        "remainingMinutes": remaining,
        "remainingSeconds": remaining * 60,
        "exhausted": remaining == 0,
        "overageMinutes": max(0, used - limit - consumed),
    }
