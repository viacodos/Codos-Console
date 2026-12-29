"""Drain committed indexing work. PostgreSQL releases the worker lock on disconnect."""
import asyncio
import logging

from sqlalchemy import select, text

from app.core.database import AsyncSessionLocal
from app.models.skybeak import ConfiguredModel, KnowledgeSource, ProcessingJob
from app.rag.pipeline import index_document_source, run_9_stage_generation_pipeline

logger = logging.getLogger(__name__)


async def process_next():
    async with AsyncSessionLocal.begin() as coordinator:
        if not await coordinator.scalar(text("SELECT pg_try_advisory_xact_lock(172923514)")):
            return False
        job_id = await coordinator.scalar(select(ProcessingJob.id).where(
            ProcessingJob.status.in_(("QUEUED", "RUNNING"))).order_by(ProcessingJob.started_at).limit(1))
        if job_id:
            await run_9_stage_generation_pipeline(job_id)
            return True
        async with AsyncSessionLocal() as db:
            source = await db.scalar(select(KnowledgeSource).where(
                KnowledgeSource.source_type == "document", KnowledgeSource.status == "PENDING"
            ).order_by(KnowledgeSource.created_at).limit(1))
            if source is None:
                return False
            source_id = source.id
            try:
                model = await db.get(ConfiguredModel, source.configured_model_id)
                await index_document_source(db, source, model.chunk_size)
            except Exception as exc:
                await db.rollback()
                source = await db.get(KnowledgeSource, source_id)
                if source:
                    source.status = "ERROR"
                    source.error_message = f"Indexing failed: {type(exc).__name__}"
                    await db.commit()
                logger.exception("Document indexing failed for %s", source_id)
            return True


async def run():
    while True:
        try:
            if await process_next():
                continue
        except Exception:
            logger.exception("Could not process SkyBeak indexing queue")
        await asyncio.sleep(2)
