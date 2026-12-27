"""DST-aware local date range conversion to half-open UTC intervals."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException

MAX_RANGE_DAYS = 366


@dataclass(frozen=True)
class DateWindow:
    start_date: date
    end_date: date
    timezone_name: str
    tz: ZoneInfo
    utc_start_aware: datetime
    utc_end_aware: datetime
    utc_start_naive: datetime
    utc_end_naive: datetime
    local_dates: list[str]


def validate_timezone(timezone_name: str) -> ZoneInfo:
    cleaned = (timezone_name or "").strip()
    if not cleaned:
        raise HTTPException(status_code=422, detail="Reporting timezone is required.")
    try:
        return ZoneInfo(cleaned)
    except (ZoneInfoNotFoundError, ValueError, KeyError) as exc:
        raise HTTPException(status_code=422, detail="Invalid IANA timezone.") from exc


def parse_date_window(
    start: date,
    end: date,
    timezone_name: str,
    now_utc: datetime | None = None,
) -> DateWindow:
    tz = validate_timezone(timezone_name)
    current_utc = now_utc or datetime.now(timezone.utc)
    if current_utc.tzinfo is None:
        current_utc = current_utc.replace(tzinfo=timezone.utc)
    today_local = current_utc.astimezone(tz).date()

    if end < start:
        raise HTTPException(status_code=422, detail="End date cannot be before start date.")
    if end > today_local:
        raise HTTPException(status_code=422, detail="Future dates are not allowed.")
    total_days = (end - start).days + 1
    if total_days > MAX_RANGE_DAYS:
        raise HTTPException(
            status_code=422,
            detail=f"Date range cannot exceed {MAX_RANGE_DAYS} calendar days.",
        )

    local_start = datetime(start.year, start.month, start.day, 0, 0, 0, tzinfo=tz)
    next_day = end + timedelta(days=1)
    local_end = datetime(next_day.year, next_day.month, next_day.day, 0, 0, 0, tzinfo=tz)

    utc_start_aware = local_start.astimezone(timezone.utc)
    utc_end_aware = local_end.astimezone(timezone.utc)
    utc_start_naive = utc_start_aware.replace(tzinfo=None)
    utc_end_naive = utc_end_aware.replace(tzinfo=None)

    local_dates = [(start + timedelta(days=offset)).isoformat() for offset in range(total_days)]

    return DateWindow(
        start_date=start,
        end_date=end,
        timezone_name=timezone_name.strip(),
        tz=tz,
        utc_start_aware=utc_start_aware,
        utc_end_aware=utc_end_aware,
        utc_start_naive=utc_start_naive,
        utc_end_naive=utc_end_naive,
        local_dates=local_dates,
    )


def to_local_date_and_hour(dt: datetime, tz: ZoneInfo) -> tuple[str, int]:
    """Convert naive UTC or timezone-aware datetime into (YYYY-MM-DD, local hour 0..23)."""
    aware = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
    local = aware.astimezone(tz)
    return local.date().isoformat(), local.hour


def to_utc_naive(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt
    return dt.astimezone(timezone.utc).replace(tzinfo=None)
