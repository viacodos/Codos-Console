import os
from pathlib import Path
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlsplit, urlunsplit
import asyncio
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool
from sqlalchemy import text
from app.core.config import settings


def _build_async_db_config(raw_url: str) -> tuple[str, dict]:
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    # Handle unencoded special characters (e.g. '@', '#', '/') inside DB passwords
    if "://" in url:
        scheme, after_scheme = url.split("://", 1)
        if "@" in after_scheme:
            userinfo, host_and_rest = after_scheme.rsplit("@", 1)
            if ":" in userinfo:
                user, password = userinfo.split(":", 1)
                encoded_password = quote(unquote(password), safe="")
                userinfo = f"{user}:{encoded_password}"
            url = f"{scheme}://{userinfo}@{host_and_rest}"

    parts = urlsplit(url)
    query_params = dict(parse_qsl(parts.query, keep_blank_values=True))
    sslmode = query_params.pop("sslmode", None)
    for libpq_param in ("channel_binding", "supa", "pgbouncer", "options"):
        query_params.pop(libpq_param, None)  # asyncpg rejects libpq/pooler-only options
    clean_url = urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(query_params), parts.fragment)
    )

    connect_args: dict = {}
    connect_args["timeout"] = 15  # asyncpg's connection timeout (seconds)
    hostname = (parts.hostname or "").lower()
    is_supabase = "supabase.co" in hostname or "supabase.com" in hostname
    is_neon = hostname.endswith(".neon.tech")

    if is_supabase or is_neon or sslmode in ("require", "verify-ca", "verify-full"):
        connect_args["ssl"] = "require"

    # Supabase PgBouncer transaction pooler (port 6543) requires disabling both
    # asyncpg's statement cache and SQLAlchemy's named prepared statements.
    if "pooler.supabase.com" in hostname or parts.port == 6543:
        connect_args["statement_cache_size"] = 0
        connect_args["prepared_statement_cache_size"] = 0
        connect_args["prepared_statement_name_func"] = lambda: ""

    return clean_url, connect_args


_db_url, _connect_args = _build_async_db_config(settings.DATABASE_URL)
_use_null_pool = bool(os.getenv("VERCEL")) or _connect_args.get("statement_cache_size") == 0
_engine_kwargs: dict = {"echo": False, "connect_args": _connect_args}
if _use_null_pool:
    _engine_kwargs["poolclass"] = NullPool
else:
    _engine_kwargs["pool_pre_ping"] = True
    _engine_kwargs["pool_recycle"] = 240
engine = create_async_engine(_db_url, **_engine_kwargs)
AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


_ANALYTICS_SCHEMA_STATEMENTS = (
    """
    ALTER TABLE users
        ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS verified_email VARCHAR(320)
    """,
    """
    ALTER TABLE cc_call_logs
        ADD COLUMN IF NOT EXISTS direction VARCHAR(16),
        ADD COLUMN IF NOT EXISTS started_at TIMESTAMP WITHOUT TIME ZONE,
        ADD COLUMN IF NOT EXISTS answered_at TIMESTAMP WITHOUT TIME ZONE,
        ADD COLUMN IF NOT EXISTS ended_at TIMESTAMP WITHOUT TIME ZONE,
        ADD COLUMN IF NOT EXISTS end_reason VARCHAR(80),
        ADD COLUMN IF NOT EXISTS transfer_attempted BOOLEAN,
        ADD COLUMN IF NOT EXISTS transfer_completed BOOLEAN,
        ADD COLUMN IF NOT EXISTS outcome_source VARCHAR(32)
    """,
    "ALTER TABLE usage_logs ADD COLUMN IF NOT EXISTS request_id VARCHAR(64)",
    """
    CREATE UNIQUE INDEX IF NOT EXISTS uq_usage_logs_request_id
        ON usage_logs (request_id) WHERE request_id IS NOT NULL
    """,
    "ALTER TABLE gateway_usage_logs ADD COLUMN IF NOT EXISTS request_id VARCHAR(64)",
    """
    CREATE UNIQUE INDEX IF NOT EXISTS uq_gateway_usage_request_id
        ON gateway_usage_logs (request_id) WHERE request_id IS NOT NULL
    """,
    "CREATE INDEX IF NOT EXISTS ix_cc_call_logs_tenant_created ON cc_call_logs (tenant_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_usage_logs_user_created ON usage_logs (user_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_gateway_usage_customer_created ON gateway_usage_logs (customer_key_id, created_at)",
    """
    INSERT INTO analytics_metric_coverage (metric_key, tracking_started_at, known_gaps, updated_at)
    VALUES
        ('voice_direction', now(), '[]'::jsonb, now()),
        ('skybeak_failures', now(), '[]'::jsonb, now()),
        ('gateway_rejections', now(), '[]'::jsonb, now())
    ON CONFLICT (metric_key) DO NOTHING
    """,
)


async def ensure_usage_analytics_schema(conn):
    """Apply idempotent additive columns/indexes for existing DBs missing migrations 014/015."""
    for statement in _ANALYTICS_SCHEMA_STATEMENTS:
        await conn.execute(text(statement))


async def init_db():
    """Enable pgvector extension (when available) and create all platform tables."""
    try:
        async with engine.begin() as conn:
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    except Exception:
        # Local Windows PostgreSQL without pgvector still supports SkyBeak fallback & all cc_* tables
        pass

    import app.models.skybeak  # noqa: F401
    import app.models.marketplace  # noqa: F401
    import app.models.call_colleague  # noqa: F401
    import app.models.user  # noqa: F401
    import app.models.usage_notifications  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await ensure_usage_analytics_schema(conn)
        migration = Path(__file__).resolve().parents[2] / "migrations/016_staff_invitations.sql"
        await conn.execute(text(migration.read_text(encoding="utf-8")))
        trusted_migration = Path(__file__).resolve().parents[2] / "migrations/018_ops_trusted_devices.sql"
        raw = await conn.get_raw_connection()
        await raw.driver_connection.execute(trusted_migration.read_text(encoding="utf-8"))


async def get_db():
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()
