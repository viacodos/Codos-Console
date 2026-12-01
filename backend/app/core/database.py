from urllib.parse import parse_qsl, quote, unquote, urlencode, urlsplit, urlunsplit
import asyncio
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import DeclarativeBase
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
    query_params.pop("channel_binding", None)  # libpq option; asyncpg does not accept it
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

    # Supabase PgBouncer transaction pooler (port 6543) requires disabling asyncpg statement cache
    if "pooler.supabase.com" in hostname or parts.port == 6543:
        connect_args["statement_cache_size"] = 0

    return clean_url, connect_args


_db_url, _connect_args = _build_async_db_config(settings.DATABASE_URL)
engine = create_async_engine(
    _db_url,
    echo=False,
    pool_pre_ping=True,
    pool_recycle=240,
    connect_args=_connect_args,
)
AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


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

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def get_db():
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()
