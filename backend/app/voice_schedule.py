"""Vercel Schedules entrypoint for Call Colleague reconciliation."""
from datetime import timedelta
import logging

from vercel.schedules import ScheduleMetadata, schedule

logger = logging.getLogger("call_colleague.schedule")


@schedule(
    cron="*/15 * * * *",
    name="reconcile",
    timezone="UTC",
    max_duration=timedelta(seconds=300),
)
async def reconcile_voice(metadata: ScheduleMetadata) -> None:
    """Run one bounded Call Colleague voice worker pass."""
    # Defer runtime imports so Vercel's build-time module discovery does not
    # require database or encryption environment variables.
    from app.voice_worker import run_once

    summary = await run_once()
    logger.info(
        "Voice reconciliation completed name=%s execution_id=%s scheduled_at=%s summary=%s",
        metadata.name,
        metadata.execution_id,
        metadata.scheduled_at,
        summary,
    )
