"""Run from backend with python -m app.voice_worker after schema initialization."""
import asyncio
from datetime import datetime, timedelta
import logging

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert

from app.api.v1.voice_common import _enforce_post_call_quota
from app.api.v1.voice_calls import _sync_vapi_calls_for_tenant
from app.core.config import settings
from app.services.voice_messages import process_message
from app.core.database import AsyncSessionLocal
from app.services.booking_tools import sync_linked_booking
from app.models.call_colleague import CcAppointment, CcCallLog, CcRateBucket, CcSyncJob, CcTenant

logger = logging.getLogger("call_colleague.worker")


async def schedule():
    async with AsyncSessionLocal.begin() as db:
        if settings.CC_ARTIFACT_RETENTION_DAYS:
            cutoff = datetime.utcnow() - timedelta(days=settings.CC_ARTIFACT_RETENTION_DAYS)
            await db.execute(update(CcCallLog).where(
                CcCallLog.created_at < cutoff,
                or_(CcCallLog.recording_url.is_not(None), func.json_array_length(CcCallLog.transcript) > 0)
            ).values(recording_url=None, transcript=[]))
        await db.execute(delete(CcRateBucket).where(CcRateBucket.expires_at <= datetime.utcnow()))
        await db.execute(insert(CcSyncJob).from_select(
            ["id"], select(CcTenant.id).where(CcTenant.vapi_assistant_id.is_not(None),
                                              CcTenant.id != "usr_demo_01")
        ).on_conflict_do_nothing())


async def run_job():
    async with AsyncSessionLocal.begin() as queue:
        job = await queue.scalar(select(CcSyncJob).where(
            CcSyncJob.attempts < 5, CcSyncJob.due_at <= datetime.utcnow()
        ).order_by(CcSyncJob.due_at).limit(1).with_for_update(skip_locked=True))
        if not job:
            return False
        try:
            async with AsyncSessionLocal() as db:
                tenant = await db.get(CcTenant, job.id)
                if tenant:
                    await _sync_vapi_calls_for_tenant(db, tenant)
                    await _enforce_post_call_quota(db, tenant)
                    if tenant.google_calendar_connected:
                        upcoming = await db.scalars(select(CcAppointment).where(
                            CcAppointment.tenant_id == tenant.id, CcAppointment.gcal_event_id.is_not(None),
                            CcAppointment.status != "cancelled", CcAppointment.starts_utc >= datetime.utcnow()))
                        for appointment in upcoming:
                            await sync_linked_booking(db, tenant, appointment)
        except Exception as exc:
            job.attempts += 1
            job.error = type(exc).__name__
            job.due_at = datetime.utcnow() + timedelta(seconds=30 * 2 ** (job.attempts - 1))
            logger.error("Call sync failed agent=%s attempt=%s error=%s", job.id, job.attempts, job.error)
        else:
            job.attempts = 0
            job.error = None
            job.due_at = datetime.utcnow() + timedelta(minutes=15)
        return True


async def run_once(*, max_messages: int = 20, max_jobs: int = 50) -> dict:
    """Execute one bounded reconciliation pass (safe for scheduled serverless runs)."""
    await schedule()
    messages_processed = 0
    for _ in range(max_messages):
        if not await process_message():
            break
        messages_processed += 1

    jobs_processed = 0
    vapi_configured = bool(settings.VAPI_PRIVATE_API_KEY)
    if vapi_configured:
        for _ in range(max_jobs):
            if not await run_job():
                break
            jobs_processed += 1
            if await process_message():
                messages_processed += 1
    else:
        logger.warning("VAPI_PRIVATE_API_KEY not configured; skipping Vapi call sync jobs")

    return {
        "messages_processed": messages_processed,
        "jobs_processed": jobs_processed,
        "vapi_configured": vapi_configured,
    }


async def main():
    if not settings.VAPI_PRIVATE_API_KEY:
        raise RuntimeError("Vapi credentials required for reconciliation")
    while True:
        await run_once()
        await asyncio.sleep(30)


if __name__ == "__main__":
    asyncio.run(main())
