"""Release regressions for the Model Hub, marketplace usage and SkyBeak."""
import os
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

from app.main import app, readiness_check
from app.core.config import settings
from app.core.security import create_access_token
from app.api.v1 import model_hub, skybeak
from app.api.v1.usage import marketplace_usage
from app.models.marketplace import Developer, GatewayUsageLog, MarketplaceProduct
from app.models.skybeak import ApiKey, BaseModelCatalog, ConfiguredModel, ProcessingJob
from app.models.user import User
from app.rag.database_destination import validate_database_destination


class AsyncAdapter:
    def __init__(self, session):
        self.session = session
        self.add = session.add

    async def execute(self, statement):
        return self.session.execute(statement)

    async def scalars(self, statement):
        return self.session.scalars(statement)

    async def commit(self):
        self.session.commit()

    async def refresh(self, obj):
        self.session.refresh(obj)


class ReleaseTests(unittest.IsolatedAsyncioTestCase):
    async def test_database_probe_requires_login(self):
        with patch.object(skybeak, "test_and_inspect_external_db", new_callable=AsyncMock) as probe:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test") as client:
                res = await client.post("/api/v1/skybeak/databases/test",
                                        json={"connection_uri": "postgresql://test:pwd@db.neon.tech/app"})
            self.assertEqual(res.status_code, 401)
            probe.assert_not_awaited()

    async def test_database_probe_rejected_destinations_never_open_connection(self):
        app.dependency_overrides[skybeak.get_current_user_id] = lambda: "u-test"
        try:
            with patch.object(model_hub.settings, "SKYBEAK_DATABASE_HOSTS", "*.neon.tech"), \
                 patch("app.rag.db_connector.create_async_engine") as async_eng, \
                 patch("app.rag.db_connector.create_engine") as sync_eng:
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test") as client:
                    for bad_uri in [
                        "postgresql://test:pwd@localhost/app",
                        "postgresql://test:pwd@127.0.0.1/app",
                        "postgresql://test:pwd@169.254.169.254/app",
                        "postgresql://test:pwd@evil.example.com/app",
                        "postgresql://test:pwd@.neon.tech/app",
                        "sqlite:///local",
                        "postgresql://test:pwd@db.neon.tech/app?host=other",
                    ]:
                        res = await client.post("/api/v1/skybeak/databases/test", json={"connection_uri": bad_uri})
                        self.assertEqual(res.status_code, 400, bad_uri)
                async_eng.assert_not_called()
                sync_eng.assert_not_called()
        finally:
            app.dependency_overrides.pop(skybeak.get_current_user_id, None)

    def test_database_destinations(self):
        with patch.object(model_hub.settings, "SKYBEAK_DATABASE_HOSTS", "*.neon.tech"):
            validate_database_destination("postgresql://test:pwd@db.neon.tech/app?sslmode=require")
            for url in [
                "postgresql://test:pwd@localhost/app",
                "postgresql://test:pwd@127.0.0.1/app",
                "postgresql://test:pwd@169.254.169.254/app",
                "postgresql://test:pwd@.neon.tech/app",
                "postgresql://test:pwd@a..neon.tech/app",
                "sqlite:///local",
                "postgresql://test:pwd@db.neon.tech/app?host=other",
            ]:
                with self.assertRaises(ValueError, msg=url):
                    validate_database_destination(url)

    async def test_readiness_tracks_database_recovery(self):
        with patch.object(app.state, "storage_initialized", False, create=True):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test") as client:
                self.assertEqual((await client.get("/ready")).status_code, 503)
                app.state.storage_initialized = True
                with patch("app.main.AsyncSessionLocal") as factory:
                    session = factory.return_value.__aenter__.return_value
                    session.execute.side_effect = [RuntimeError(), None]
                    self.assertEqual((await client.get("/ready")).status_code, 503)
                    ok = await client.get("/ready")
                    self.assertEqual(ok.status_code, 200)
                    self.assertEqual(ok.json(), {"status": "ready"})

    async def test_generation_preserves_existing_keys(self):
        for count in (0, 1, 2):
            engine = create_engine("sqlite://")
            with Session(engine) as session:
                for table in (ApiKey, ConfiguredModel, ProcessingJob):
                    table.__table__.create(engine)
                for index in range(count):
                    session.add(ApiKey(id=f"k-{index}", user_id="u", configured_model_id="m",
                                       key_prefix=f"pref-{index}", key_hash=f"hash-{index}", is_active=True))
                session.commit()
                with patch.object(skybeak, "_get_owned_model", return_value=SimpleNamespace(id="m")):
                    result = await skybeak.trigger_generate_model("m", BackgroundTasks(), "u", AsyncAdapter(session))
                self.assertEqual(result["initial_api_key"] is None, count > 0)
                keys = session.scalars(select(ApiKey).order_by(ApiKey.id)).all()
                self.assertEqual(len(keys), max(1, count))
                self.assertTrue(all(key.is_active for key in keys))
                if count > 0:
                    self.assertEqual([(k.id, k.key_prefix, k.key_hash) for k in keys],
                                     [(f"k-{i}", f"pref-{i}", f"hash-{i}") for i in range(count)])
            engine.dispose()

        # Model with only a revoked key mints one new active key and preserves the revoked row
        engine = create_engine("sqlite://")
        with Session(engine) as session:
            for table in (ApiKey, ConfiguredModel, ProcessingJob):
                table.__table__.create(engine)
            session.add(ApiKey(id="k-revoked", user_id="u", configured_model_id="m",
                               key_prefix="pref-old", key_hash="hash-old", is_active=False))
            session.commit()
            with patch.object(skybeak, "_get_owned_model", return_value=SimpleNamespace(id="m")):
                result = await skybeak.trigger_generate_model("m", BackgroundTasks(), "u", AsyncAdapter(session))
            self.assertIsNotNone(result["initial_api_key"])
            keys = session.scalars(select(ApiKey)).all()
            self.assertEqual(len(keys), 2)
            self.assertEqual(sum(1 for k in keys if k.is_active), 1)
            self.assertEqual(sum(1 for k in keys if not k.is_active and k.id == "k-revoked"), 1)
        engine.dispose()

    def test_supabase_pooler_url_strips_libpq_and_disables_stmt_cache(self):
        from app.core.database import _build_async_db_config
        clean_url, connect_args = _build_async_db_config(
            "postgres://postgres.projref:p%40ss@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
            "?sslmode=require&supa=base-pooler.x&pgbouncer=true&channel_binding=require"
        )
        self.assertTrue(clean_url.startswith("postgresql+asyncpg://"))
        for bad in ("sslmode=", "supa=", "pgbouncer=", "channel_binding="):
            self.assertNotIn(bad, clean_url)
        self.assertEqual(connect_args.get("ssl"), "require")
        self.assertEqual(connect_args.get("statement_cache_size"), 0)
        self.assertEqual(connect_args.get("prepared_statement_cache_size"), 0)
        name_fn = connect_args.get("prepared_statement_name_func")
        self.assertTrue(callable(name_fn))
        self.assertEqual(name_fn(), "")

    async def test_marketplace_usage_is_scoped_to_owner_and_product(self):
        engine = create_engine("sqlite://")
        with Session(engine) as session:
            for table in (ApiKey, MarketplaceProduct, GatewayUsageLog):
                table.__table__.create(engine)
            for slug in ("one", "two"):
                session.add(MarketplaceProduct(id=slug, slug=slug, developer_id="dev", product_type="api",
                    name=slug, category="test", short_description="", detailed_description="", base_url=""))
            for owner in ("a", "b"):
                session.add(ApiKey(id=owner, user_id=owner, configured_model_id="model",
                                   key_prefix=owner, key_hash=owner))
            for owner, product, status in [("a", "one", 200), ("a", "one", 500),
                                            ("b", "one", 200), ("a", "two", 200)]:
                session.add(GatewayUsageLog(product_id=product, customer_key_id=owner, developer_id="dev",
                            endpoint="/test", method="GET", status_code=status, latency_ms=85))
            session.commit()
            for owner, expected in [("a", 2), ("b", 1), ("empty", 0)]:
                result = await marketplace_usage("one", SimpleNamespace(id=owner), AsyncAdapter(session))
                self.assertEqual(result["requests"], expected)
                self.assertEqual(result["successes"], min(1, expected))
                self.assertEqual(len(result["records"]), expected)
                self.assertEqual(sum(day["requests"] for day in result["daily"]), expected)
        engine.dispose()

    async def test_purchase_only_unlocks_matching_model(self):
        state = {"active_subscriptions": [{"product_id": "sku-a", "status": "active"}]}
        plans = {"a": {"developer": "sku-a"}, "b": {"developer": "sku-b"}}
        with patch.object(model_hub.settings, "MODEL_HUB_POLAR_PRODUCTS", plans), patch.object(
                model_hub.settings, "CC_POLAR_TOKEN", "test"), patch.object(model_hub, "polar", return_value=state):
            self.assertEqual(await model_hub.active_plan("u", model_hub.products_for("a")), "developer")
            db = AsyncMock()
            with patch.object(model_hub.model_engine, "generate") as generate:
                with self.assertRaises(HTTPException) as failure:
                    await model_hub.generate("b", model_hub.Prompt(input="hello"), "u", db, "web_chat", "b")
                self.assertEqual(failure.exception.status_code, 402)
                generate.assert_not_called()


@unittest.skipUnless(
    os.getenv("CC_DISPOSABLE_DB") == "1"
    and settings.DATABASE_URL.startswith("postgresql://cc_test@127.0.0.1:"),
    "Disposable database only",
)
class ReleasePostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from app.core.database import Base, engine
        self.addAsyncCleanup(engine.dispose)
        async with engine.begin() as conn:
            await conn.run_sync(
                Base.metadata.create_all,
                tables=[t for t in Base.metadata.sorted_tables if t.name != "document_chunks"],
            )
            await conn.execute(text(
                "TRUNCATE TABLE gateway_usage_logs, marketplace_products, developers, "
                "processing_jobs, api_keys, configured_models, base_model_catalog, users "
                "RESTART IDENTITY CASCADE"
            ))

    async def asyncTearDown(self):
        from app.core.database import engine
        async with engine.begin() as conn:
            await conn.execute(text(
                "TRUNCATE TABLE gateway_usage_logs, marketplace_products, developers, "
                "processing_jobs, api_keys, configured_models, base_model_catalog, users "
                "RESTART IDENTITY CASCADE"
            ))

    async def test_readiness_postgres_lifecycle(self):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test") as client:
            with patch.object(app.state, "storage_initialized", False, create=True):
                self.assertEqual((await client.get("/ready")).status_code, 503)
                app.state.storage_initialized = True
                self.assertEqual((await client.get("/ready")).status_code, 200)
                with patch("app.main.AsyncSessionLocal") as factory:
                    session = factory.return_value.__aenter__.return_value
                    session.execute.side_effect = RuntimeError("db down")
                    self.assertEqual((await client.get("/ready")).status_code, 503)
                recovered = await client.get("/ready")
                self.assertEqual(recovered.status_code, 200)
                self.assertEqual(recovered.json(), {"status": "ready"})

    async def test_generation_multiple_keys_postgres(self):
        from app.core.database import AsyncSessionLocal

        async with AsyncSessionLocal() as db:
            db.add(User(id="rel-u", email="rel-u@example.test", full_name="Rel User"))
            db.add(BaseModelCatalog(
                id="rel-base", name="Rel Base", category="general",
                base_hf_repo="example/base", description="", default_system_prompt="Help",
            ))
            await db.flush()
            for count in (0, 1, 2):
                mid = f"rel-m-{count}"
                db.add(ConfiguredModel(
                    id=mid, user_id="rel-u", name=f"Model {count}", base_model_id="rel-base", status="READY",
                ))
                await db.flush()
                for idx in range(count):
                    db.add(ApiKey(
                        id=f"{mid}-k-{idx}", user_id="rel-u", configured_model_id=mid,
                        key_prefix=f"pref-{count}-{idx}", key_hash=f"hash-{count}-{idx}", is_active=True,
                    ))
                await db.commit()
                result = await skybeak.trigger_generate_model(mid, BackgroundTasks(), "rel-u", db)
                self.assertEqual(result["initial_api_key"] is None, count > 0)
                keys = (await db.scalars(
                    select(ApiKey).where(ApiKey.configured_model_id == mid).order_by(ApiKey.id)
                )).all()
                self.assertEqual(len(keys), max(1, count))
                self.assertTrue(all(k.is_active for k in keys))
                if count > 0:
                    self.assertEqual(
                        [(k.id, k.key_prefix, k.key_hash) for k in keys],
                        [(f"{mid}-k-{i}", f"pref-{count}-{i}", f"hash-{count}-{i}") for i in range(count)],
                    )

    async def test_marketplace_usage_postgres_empty_populated_and_isolated(self):
        from app.core.database import AsyncSessionLocal

        now = datetime.now(timezone.utc).replace(tzinfo=None)
        async with AsyncSessionLocal() as db:
            db.add_all([
                User(id="mp-empty", email="mp-empty@example.test", full_name="Empty Buyer"),
                User(id="mp-a", email="mp-a@example.test", full_name="Buyer A"),
                User(id="mp-b", email="mp-b@example.test", full_name="Buyer B"),
                Developer(
                    id="mp-dev",
                    developer_name="Via Codos",
                    email="dev@example.test",
                    country="US",
                    support_contact="dev@example.test",
                ),
                BaseModelCatalog(
                    id="mp-base", name="MP Base", category="general",
                    base_hf_repo="example/mp", description="", default_system_prompt="Help",
                ),
            ])
            await db.flush()
            db.add(ConfiguredModel(id="mp-model", user_id="mp-a", name="MP Model", base_model_id="mp-base"))
            for slug in ("one", "two"):
                db.add(MarketplaceProduct(
                    id=f"prod-{slug}", slug=slug, developer_id="mp-dev", product_type="api",
                    name=slug, category="test", short_description="", detailed_description="", base_url="",
                ))
            await db.flush()
            for uid in ("mp-a", "mp-b"):
                db.add(ApiKey(
                    id=f"key-{uid}", user_id=uid, configured_model_id="mp-model",
                    key_prefix=f"pk-{uid}", key_hash=f"kh-{uid}", is_active=True,
                ))
            await db.flush()
            db.add_all([
                GatewayUsageLog(product_id="prod-one", customer_key_id="key-mp-a", developer_id="mp-dev",
                                endpoint="/v1/a", method="GET", status_code=200, latency_ms=80, created_at=now),
                GatewayUsageLog(product_id="prod-one", customer_key_id="key-mp-a", developer_id="mp-dev",
                                endpoint="/v1/b", method="POST", status_code=500, latency_ms=120, created_at=now),
                GatewayUsageLog(product_id="prod-one", customer_key_id="key-mp-b", developer_id="mp-dev",
                                endpoint="/v1/c", method="GET", status_code=200, latency_ms=60, created_at=now),
                GatewayUsageLog(product_id="prod-two", customer_key_id="key-mp-a", developer_id="mp-dev",
                                endpoint="/v1/d", method="GET", status_code=200, latency_ms=50, created_at=now),
            ])
            await db.commit()

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test") as client:
            unauth = await client.get("/api/v1/usage/marketplace/one")
            self.assertEqual(unauth.status_code, 401)

            empty = await client.get(
                "/api/v1/usage/marketplace/one",
                headers={"Authorization": f"Bearer {create_access_token('mp-empty')}"},
            )
            self.assertEqual(empty.status_code, 200)
            e_body = empty.json()
            self.assertEqual(e_body["requests"], 0)
            self.assertEqual(e_body["successes"], 0)
            self.assertIsNone(e_body["averageLatency"])
            self.assertEqual(len(e_body["daily"]), 14)
            self.assertEqual(e_body["records"], [])

            res_a = await client.get(
                "/api/v1/usage/marketplace/one",
                headers={"Authorization": f"Bearer {create_access_token('mp-a')}"},
            )
            self.assertEqual(res_a.status_code, 200)
            a_body = res_a.json()
            self.assertEqual(a_body["requests"], 2)
            self.assertEqual(a_body["successes"], 1)
            self.assertEqual(a_body["averageLatency"], 100)
            self.assertEqual(sum(d["requests"] for d in a_body["daily"]), 2)
            self.assertEqual(len(a_body["records"]), 2)
            self.assertTrue(type(a_body["requests"]) is int and type(a_body["successes"]) is int)

            res_b = await client.get(
                "/api/v1/usage/marketplace/one",
                headers={"Authorization": f"Bearer {create_access_token('mp-b')}"},
            )
            self.assertEqual(res_b.status_code, 200)
            b_body = res_b.json()
            self.assertEqual(b_body["requests"], 1)
            self.assertEqual(b_body["successes"], 1)
            self.assertEqual(len(b_body["records"]), 1)
            self.assertEqual(b_body["records"][0]["endpoint"], "/v1/c")

    async def test_supabase_migration_and_rls_lockdown(self):
        from scripts.migrate_supabase import run_supabase_migration

        with self.assertRaises(ValueError):
            await run_supabase_migration(
                "postgresql://u:p@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
            )

        first = await run_supabase_migration(settings.DATABASE_URL)
        second = await run_supabase_migration(settings.DATABASE_URL)
        for summary in (first, second):
            self.assertEqual(summary["missing_tables"], [])
            self.assertTrue(summary["ops_immutable_trigger"])
            self.assertEqual(summary["tables_without_rls"], [])
            self.assertIn("017_supabase_rls_lockdown.sql", summary["migrations_applied"])
