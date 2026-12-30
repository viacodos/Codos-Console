"""Idempotent Supabase PostgreSQL migration & RLS lockdown runner.

Run from backend/ against a direct/session PostgreSQL connection (port 5432, NOT PgBouncer 6543):
    python scripts/migrate_supabase.py
    python scripts/migrate_supabase.py --verify-only
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings
from app.core.database import Base, _build_async_db_config, ensure_usage_analytics_schema
from app.services.model_engine import seed_base_models
from app.services.vapi_service import seed_call_colleague_defaults

logger = logging.getLogger("migrate_supabase")

MIGRATIONS_DIR = BACKEND_DIR / "migrations"

ORDERED_MIGRATIONS: tuple[str, ...] = (
    "20261130_users_rbac.sql",
    "20261130_pending_billing.sql",
    "20261119_marketplace_developers.sql",
    "20261120_marketplace_product_integration.sql",
    "20261121_marketplace_commercial_signoff.sql",
    # 001_call_colleague.sql is superseded by Base.metadata.create_all above and
    # contains legacy demo INSERT rows (usr_demo_01) incompatible with newer NOT NULL columns.
    "002_call_colleague_calendar.sql",
    "003_call_colleague_telephony.sql",
    "004_call_colleague_llm_model.sql",
    "005_call_colleague_dtmf_keypad.sql",
    "006_call_colleague_custom_industry.sql",
    "007_call_colleague_usage_tracking.sql",
    "008_call_colleague_billing.sql",
    "009_call_colleague_jobs.sql",
    "010_call_colleague_provision.sql",
    "011_call_colleague_notifications.sql",
    "012_service_balances.sql",
    "013_operations.sql",
    "014_usage_analytics_notifications.sql",
    "015_usage_analytics_telemetry.sql",
    "016_staff_invitations.sql",
    "018_ops_trusted_devices.sql",
    "017_supabase_rls_lockdown.sql",
)

REQUIRED_TABLES: tuple[str, ...] = (
    "users",
    "user_service_subscriptions",
    "service_balances",
    "ops_staff",
    "ops_sessions",
    "ops_trusted_devices",
    "ops_events",
    "ops_staff_invites",
    "usage_notification_preferences",
    "usage_alert_states",
    "usage_notification_deliveries",
    "user_email_verifications",
    "analytics_metric_coverage",
    "cc_tenants",
    "configured_models",
    "marketplace_products",
    "gateway_usage_logs",
)


def _check_pooler_url(database_url: str, allow_pooler: bool) -> None:
    parsed = urlsplit(database_url.strip())
    if parsed.port == 6543 and not allow_pooler:
        raise ValueError(
            "Refusing to run DDL migrations over Supabase PgBouncer transaction pooler (port 6543). "
            "Use the direct or session pooler connection string on port 5432, or pass --allow-pooler."
        )


async def run_supabase_migration(
    database_url: str,
    *,
    allow_pooler: bool = False,
    verify_only: bool = False,
) -> dict:
    _check_pooler_url(database_url, allow_pooler)
    clean_url, connect_args = _build_async_db_config(database_url)
    engine = create_async_engine(clean_url, echo=False, pool_pre_ping=True, connect_args=connect_args)
    migrations_applied: list[str] = []

    try:
        pgvector_enabled = False
        if not verify_only:
            # Import models so Base.metadata includes all platform tables.
            import app.models.call_colleague  # noqa: F401
            import app.models.marketplace  # noqa: F401
            import app.models.skybeak  # noqa: F401
            import app.models.usage_notifications  # noqa: F401
            import app.models.user  # noqa: F401

            try:
                async with engine.begin() as conn:
                    await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public"))
            except Exception as exc:
                logger.warning("pgvector extension could not be enabled (%s); continuing without vector table", type(exc).__name__)

            async with engine.begin() as conn:
                pgvector_enabled = bool(
                    await conn.scalar(text("SELECT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector')"))
                )
                tables = [
                    table
                    for table in Base.metadata.sorted_tables
                    if pgvector_enabled or table.name != "document_chunks"
                ]
                await conn.run_sync(Base.metadata.create_all, tables=tables)

            for filename in ORDERED_MIGRATIONS:
                sql_path = MIGRATIONS_DIR / filename
                sql = sql_path.read_text(encoding="utf-8-sig")
                async with engine.begin() as conn:
                    raw_conn = await conn.get_raw_connection()
                    await raw_conn.driver_connection.execute(sql)
                migrations_applied.append(filename)

            async with engine.begin() as conn:
                await ensure_usage_analytics_schema(conn)

            session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
            async with session_factory() as db:
                await seed_base_models(db)
                await seed_call_colleague_defaults(db)
                await db.commit()

        async with engine.connect() as conn:
            pgvector_enabled = bool(
                await conn.scalar(text("SELECT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector')"))
            )
            existing_tables = set(
                (
                    await conn.execute(
                        text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
                    )
                ).scalars().all()
            )
            missing_tables = [name for name in REQUIRED_TABLES if name not in existing_tables]
            ops_immutable_trigger = bool(
                await conn.scalar(
                    text(
                        "SELECT EXISTS ("
                        "  SELECT 1 FROM pg_trigger t "
                        "  JOIN pg_class c ON c.oid = t.tgrelid "
                        "  JOIN pg_namespace n ON n.oid = c.relnamespace "
                        "  WHERE n.nspname = 'public' "
                        "    AND c.relname = 'ops_events' "
                        "    AND t.tgname = 'ops_immutable' "
                        "    AND NOT t.tgisinternal"
                        ")"
                    )
                )
            )
            tables_without_rls = sorted(
                (
                    await conn.execute(
                        text(
                            "SELECT tablename FROM pg_tables "
                            "WHERE schemaname = 'public' AND rowsecurity = false"
                        )
                    )
                ).scalars().all()
            )

        summary = {
            "pgvector_enabled": pgvector_enabled,
            "migrations_applied": migrations_applied,
            "missing_tables": missing_tables,
            "ops_immutable_trigger": ops_immutable_trigger,
            "tables_without_rls": tables_without_rls,
        }
        if missing_tables or not ops_immutable_trigger or tables_without_rls:
            raise RuntimeError(f"Supabase migration verification failed: {json.dumps(summary)}")
        return summary
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    default_url = (os.getenv("POSTGRES_URL_NON_POOLING") or "").strip() or settings.DATABASE_URL
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", default=default_url, help="Target PostgreSQL connection URL")
    parser.add_argument("--allow-pooler", action="store_true", help="Allow running against port 6543")
    parser.add_argument("--verify-only", action="store_true", help="Only verify schema, trigger, and RLS state")
    args = parser.parse_args(argv)
    summary = asyncio.run(
        run_supabase_migration(
            args.database_url,
            allow_pooler=args.allow_pooler,
            verify_only=args.verify_only,
        )
    )
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
