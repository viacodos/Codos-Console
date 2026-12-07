from contextlib import asynccontextmanager, suppress
import asyncio
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.call_colleague import router as call_colleague_router
from app.api.v1.skybeak import router as skybeak_router
from app.api.v1.users import router as users_router
from app.api.v1.admin import router as admin_router
from app.api.v1.usage import router as usage_router
from app.api.auth import router as auth_router
from app.api.marketplace import router as marketplace_router
from app.api.gateway import router as gateway_router
from app.core.config import settings
from app.core.database import AsyncSessionLocal, init_db
from app.models.marketplace import Developer, GatewayUsageLog, MarketplaceProduct
from app.services.model_engine import seed_base_models
from app.services.vapi_service import seed_call_colleague_defaults
from app.models.user import User
from app.core.security import hash_password, verify_password
from sqlalchemy import select
import logging
import secrets

logger = logging.getLogger(__name__)


async def _initialize_storage():
    await init_db()
    async with AsyncSessionLocal() as db:
        await seed_base_models(db)
        await seed_call_colleague_defaults(db)
        admin_email = (settings.ADMIN_EMAIL or ("adminViaCodos@gmail.com" if "localhost" in settings.FRONTEND_URL else "")).strip().lower()
        if admin_email:
            admin = await db.scalar(select(User).where(User.email == admin_email))
            legacy_admin = await db.scalar(select(User).where(User.email == "admin@localhost", User.role == "admin"))
            if legacy_admin and legacy_admin.email != admin_email:
                if admin is None:
                    legacy_admin.email = admin_email
                    admin = legacy_admin
                else:
                    legacy_admin.role = "user"
                    legacy_admin.account_status = "suspended"
            generated_password = None
            if admin is None:
                password = settings.ADMIN_PASSWORD or secrets.token_urlsafe(18)
                db.add(User(full_name="Local Admin", email=admin_email,
                            password_hash=hash_password(password), role="admin"))
                if not settings.ADMIN_PASSWORD:
                    generated_password = password
            elif admin.role != "admin":
                password = settings.ADMIN_PASSWORD or secrets.token_urlsafe(18)
                admin.role = "admin"
                admin.auth_provider = "email"
                admin.google_sub = None
                admin.password_hash = hash_password(password)
                if not settings.ADMIN_PASSWORD:
                    generated_password = password
            elif settings.ADMIN_PASSWORD and not verify_password(settings.ADMIN_PASSWORD, admin.password_hash):
                admin.password_hash = hash_password(settings.ADMIN_PASSWORD)
            await db.commit()
            if generated_password:
                logger.warning("Local admin login: %s / %s (set ADMIN_PASSWORD to control this)", admin_email, generated_password)


@asynccontextmanager
async def lifespan(app: FastAPI):
    async def initialize_with_retry():
        while True:
            try:
                await _initialize_storage()
                return
            except Exception:
                logger.exception("Platform database initialization failed; retrying in 10 seconds")
                await asyncio.sleep(10)

    initialization = asyncio.create_task(initialize_with_retry())
    try:
        yield
    finally:
        initialization.cancel()
        with suppress(asyncio.CancelledError):
            await initialization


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

app.include_router(skybeak_router, prefix=settings.API_V1_STR)
app.include_router(marketplace_router, prefix=settings.API_V1_STR)
app.include_router(gateway_router, prefix=settings.API_V1_STR)
app.include_router(call_colleague_router, prefix=settings.API_V1_STR)
app.include_router(users_router, prefix=settings.API_V1_STR)
app.include_router(auth_router, prefix=settings.API_V1_STR)
app.include_router(admin_router, prefix=settings.API_V1_STR)
app.include_router(usage_router, prefix=settings.API_V1_STR)
app.include_router(usage_router, prefix="/v1", include_in_schema=False)


@app.get("/health")
async def health_check():
    return {"status": "ok", "inference_mode": settings.INFERENCE_MODE}
