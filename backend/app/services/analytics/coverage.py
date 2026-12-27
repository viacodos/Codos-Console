"""Coverage metadata reader and interval helpers for Milestone 2 telemetry."""

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.usage_notifications import AnalyticsMetricCoverage
from app.services.analytics.date_ranges import DateWindow


@dataclass(frozen=True)
class CoverageWindow:
    metric_key: str
    status: str  # "full" | "partial" | "unavailable"
    tracking_started_at: Optional[datetime]
    covered_start_naive: Optional[datetime]
    covered_end_naive: Optional[datetime]
    covered_start_date: Optional[str]
    covered_end_date: Optional[str]
    known_gaps: list[dict[str, Any]]
    gap_intervals_naive: list[tuple[datetime, datetime]]

    def is_covered(self, dt_naive: datetime) -> bool:
        if self.status == "unavailable" or self.covered_start_naive is None or self.covered_end_naive is None:
            return False
        if not (self.covered_start_naive <= dt_naive < self.covered_end_naive):
            return False
        for g_start, g_end in self.gap_intervals_naive:
            if g_start <= dt_naive < g_end:
                return False
        return True

    def to_detail_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "trackingStartedAt": (
                self.tracking_started_at.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
                if self.tracking_started_at
                else None
            ),
            "coveredStart": self.covered_start_date,
            "coveredEnd": self.covered_end_date,
            "knownGaps": self.known_gaps,
        }


def _parse_iso_naive_utc(raw: Any) -> Optional[datetime]:
    if not isinstance(raw, str) or not raw.strip():
        return None
    try:
        dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
        if dt.tzinfo is None:
            return dt
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    except ValueError:
        return None


async def read_metric_coverage(
    db: AsyncSession,
    metric_key: str,
    window: DateWindow,
) -> CoverageWindow:
    try:
        async with db.begin_nested():
            row = await db.get(AnalyticsMetricCoverage, metric_key)
    except Exception:
        row = None

    if row is None or row.tracking_started_at is None:
        return CoverageWindow(
            metric_key=metric_key,
            status="unavailable",
            tracking_started_at=None,
            covered_start_naive=None,
            covered_end_naive=None,
            covered_start_date=None,
            covered_end_date=None,
            known_gaps=[],
            gap_intervals_naive=[],
        )

    started_aware = (
        row.tracking_started_at.replace(tzinfo=timezone.utc)
        if row.tracking_started_at.tzinfo is None
        else row.tracking_started_at.astimezone(timezone.utc)
    )
    started_naive = started_aware.replace(tzinfo=None)
    gaps = list(row.known_gaps) if isinstance(row.known_gaps, list) else []
    gap_intervals: list[tuple[datetime, datetime]] = []
    for g in gaps:
        if isinstance(g, dict):
            gs = _parse_iso_naive_utc(g.get("start"))
            ge = _parse_iso_naive_utc(g.get("end"))
            if gs and ge and ge > gs:
                gap_intervals.append((gs, ge))

    if started_naive >= window.utc_end_naive:
        return CoverageWindow(
            metric_key=metric_key,
            status="unavailable",
            tracking_started_at=started_aware,
            covered_start_naive=None,
            covered_end_naive=None,
            covered_start_date=None,
            covered_end_date=None,
            known_gaps=gaps,
            gap_intervals_naive=gap_intervals,
        )

    cov_start = max(window.utc_start_naive, started_naive)
    cov_end = window.utc_end_naive
    has_gap_overlap = any(gs < cov_end and ge > cov_start for gs, ge in gap_intervals)
    is_partial = started_naive > window.utc_start_naive or has_gap_overlap

    cov_start_date = cov_start.replace(tzinfo=timezone.utc).astimezone(window.tz).date().isoformat()
    cov_end_date = window.end_date.isoformat()

    return CoverageWindow(
        metric_key=metric_key,
        status="partial" if is_partial else "full",
        tracking_started_at=started_aware,
        covered_start_naive=cov_start,
        covered_end_naive=cov_end,
        covered_start_date=cov_start_date,
        covered_end_date=cov_end_date,
        known_gaps=gaps,
        gap_intervals_naive=gap_intervals,
    )
