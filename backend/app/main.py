from contextlib import asynccontextmanager, suppress
import asyncio
import os
from fastapi import FastAPI, HTTPException
from sqlalchemy import text
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.call_colleague import router as call_colleague_router
from app.api.v1.skybeak import router as skybeak_router
from app.api.v1.users import router as users_router
from app.jobs.index_skybeak import run as run_index_worker
from app.api.v1.model_hub import router as model_hub_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.operations import router as admin_router
from app.core.operations import router as session_router
from app.api.v1.staff_invites import router as staff_invites_router
from app.api.v1.usage import router as usage_router
from app.api.auth import router as auth_router
from app.api.marketplace import router as marketplace_router
from app.api.gateway import router as gateway_router
from app.core.config import settings
from app.core.database import AsyncSessionLocal, init_db
from app.models.marketplace import Developer, GatewayUsageLog, MarketplaceProduct
from app.services.model_engine import seed_base_models
from app.services.vapi_service import seed_call_colleague_defaults
import logging

logger = logging.getLogger(__name__)


async def _initialize_storage():
    await init_db()
    async with AsyncSessionLocal() as db:
        await seed_base_models(db)
        await seed_call_colleague_defaults(db)
        await db.commit()


async def _initialize_serverless_storage():
    from app.models.skybeak import BaseModelCatalog
    async with AsyncSessionLocal() as db:
        await db.execute(text("SELECT 1"))
        has_models = await db.scalar(text("SELECT 1 FROM base_model_catalog LIMIT 1"))
        if not has_models:
            await seed_base_models(db)
            await seed_call_colleague_defaults(db)
            await db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.storage_initialized = False
    worker_task: asyncio.Task | None = None
    on_vercel = bool(os.getenv("VERCEL"))

    async def initialize_with_retry():
        nonlocal worker_task
        while True:
            try:
                if on_vercel:
                    await _initialize_serverless_storage()
                    app.state.storage_initialized = True
                    return
                await _initialize_storage()
                app.state.storage_initialized = True
                worker_task = asyncio.create_task(run_index_worker())
                return
            except Exception:
                logger.exception("Platform database initialization failed; retrying in 10 seconds")
                if on_vercel:
                    return
                await asyncio.sleep(10)

    if on_vercel:
        await initialize_with_retry()
        yield
        return

    initialization = asyncio.create_task(initialize_with_retry())
    try:
        yield
    finally:
        initialization.cancel()
        with suppress(asyncio.CancelledError):
            await initialization
        if worker_task is not None:
            worker_task.cancel()
            with suppress(asyncio.CancelledError):
                await worker_task


app = FastAPI(
    title="Codos Console Unified API (SkyBeak AI + CallColleague.ai)",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(model_hub_router, prefix=settings.API_V1_STR)
app.include_router(skybeak_router, prefix=settings.API_V1_STR)
app.include_router(marketplace_router, prefix=settings.API_V1_STR)
app.include_router(gateway_router, prefix=settings.API_V1_STR)
app.include_router(call_colleague_router, prefix=settings.API_V1_STR)
app.include_router(users_router, prefix=settings.API_V1_STR)
app.include_router(analytics_router, prefix=settings.API_V1_STR)
app.include_router(auth_router, prefix=settings.API_V1_STR)
app.include_router(staff_invites_router, prefix=settings.API_V1_STR)
app.include_router(session_router, prefix=settings.API_V1_STR)
app.include_router(admin_router, prefix=settings.API_V1_STR)
app.include_router(usage_router, prefix=settings.API_V1_STR)
app.include_router(usage_router, prefix="/v1", include_in_schema=False)


@app.get("/health")
async def health_check():
    return {"status": "ok", "inference_mode": settings.INFERENCE_MODE}

@app.get("/ready")
async def readiness_check():
    if not getattr(app.state, "storage_initialized", False):
        raise HTTPException(503, "Storage is initializing")
    try:
        async with asyncio.timeout(3), AsyncSessionLocal() as db:
            await db.execute(text("SELECT 1"))
    except Exception:
        raise HTTPException(503, "Storage is unavailable") from None
    return {"status": "ready"}
