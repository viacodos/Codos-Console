"""Milestone 1 analytics backend tests: isolation, voice/skybeak/marketplace accuracy, and DST date windows."""

from datetime import date, datetime, timezone
import os
from pathlib import Path
import unittest
from unittest.mock import patch

from fastapi import HTTPException, Response
from sqlalchemy import text

from app.api.v1.analytics import get_my_analytics
from app.core.config import settings
from app.models.call_colleague import CcAppointment, CcArchivedUsage, CcCallLog, CcTenant
from app.models.marketplace import Developer, GatewayUsageLog, MarketplaceProduct
from app.models.skybeak import ApiKey, BaseModelCatalog, ConfiguredModel, UsageLog
from app.models.user import ServiceBalance, User
from app.services.analytics.date_ranges import parse_date_window


class DateRangeUnitTests(unittest.TestCase):
    def test_dst_and_validation(self):
        now_utc = datetime(2026, 12, 22, 12, 0, tzinfo=timezone.utc)
        # Asia/Colombo is UTC+05:30 (no DST)
        colombo = parse_date_window(date(2026, 12, 1), date(2026, 12, 1), "Asia/Colombo", now_utc)
        self.assertEqual(colombo.utc_start_naive, datetime(2026, 11, 30, 18, 30))
        self.assertEqual(colombo.utc_end_naive, datetime(2026, 12, 1, 18, 30))

        # DST spring-forward in America/New_York (2026-03-08 is 23 hours)
        spring = parse_date_window(date(2026, 3, 8), date(2026, 3, 8), "America/New_York", now_utc)
        self.assertEqual((spring.utc_end_aware - spring.utc_start_aware).total_seconds(), 23 * 3600)

        # DST fall-back in America/New_York (2026-11-01 is 25 hours)
        fall = parse_date_window(date(2026, 11, 1), date(2026, 11, 1), "America/New_York", now_utc)
        self.assertEqual((fall.utc_end_aware - fall.utc_start_aware).total_seconds(), 25 * 3600)

        # Reject future, reversed, invalid TZ, and > 366 days
        with self.assertRaises(HTTPException) as ctx:
            parse_date_window(date(2026, 12, 20), date(2026, 12, 23), "UTC", now_utc)
        self.assertEqual(ctx.exception.status_code, 422)

        with self.assertRaises(HTTPException):
            parse_date_window(date(2026, 12, 10), date(2026, 12, 5), "UTC", now_utc)

        with self.assertRaises(HTTPException):
            parse_date_window(date(2026, 12, 1), date(2026, 12, 2), "Invalid/Zone", now_utc)

        with self.assertRaises(HTTPException):
            parse_date_window(date(2025, 12, 21), date(2026, 12, 22), "UTC", now_utc)


@unittest.skipUnless(
    os.getenv("CC_DISPOSABLE_DB") == "1"
    and settings.DATABASE_URL.startswith("postgresql://cc_test@127.0.0.1:"),
    "Requires disposable loopback PostgreSQL cluster",
)
class AnalyticsPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from app.core.database import AsyncSessionLocal, Base, engine

        self.addAsyncCleanup(engine.dispose)
        self.engine = engine
        self.session_factory = AsyncSessionLocal
        async with engine.begin() as conn:
            await conn.run_sync(
                Base.metadata.create_all,
                tables=[t for t in Base.metadata.sorted_tables if t.name != "document_chunks"],
            )
            raw = await conn.get_raw_connection()
            await raw.driver_connection.execute(
                Path("migrations/013_operations.sql").read_text(encoding="utf-8-sig")
            )
            await raw.driver_connection.execute(
                Path("migrations/014_usage_analytics_notifications.sql").read_text(encoding="utf-8-sig")
            )

    async def asyncTearDown(self):
        async with self.session_factory() as db:
            await db.execute(
                text(
                    "TRUNCATE usage_notification_deliveries, usage_alert_states, "
                    "usage_notification_preferences, user_email_verifications, "
                    "gateway_usage_logs, api_keys, usage_logs, configured_models, "
                    "marketplace_products, developers, cc_archived_usage, cc_appointments, "
                    "cc_call_logs, cc_tenants, service_balances, users CASCADE"
                )
            )
            await db.commit()

    async def test_paid_topups_reconcile_across_customer_and_admin_views(self):
        import asyncio
        from uuid import uuid4
        from app.api.v1.operations import Entry, post, preview, records
        from app.api.v1.users import my_balances, my_billing
        from app.api.v1.voice_common import PLAN_USAGE_CONFIG

        staff = {"id": "test-owner", "permission": "owner", "fresh": True}
        today = datetime.now(timezone.utc).date()
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        buyer = User(id="reconcile", email="reconcile@test.local", full_name="Test buyer")
        other = User(id="other-buyer", email="other@test.local", full_name="Other buyer")

        async def commit(entry):
            async with self.session_factory() as writer:
                return await post(entry, staff, writer)

        with patch.object(settings, "OPS_WRITES", True):
            async with self.session_factory() as db:
                db.add_all([buyer, other])
                await db.flush()
                db.add(CcTenant(id="reconcile-agent", user_id=buyer.id, business_name="Test agent",
                                plan_tier="starter", voice_persona={}, billing_cycle_anchor=now))
                await db.flush()
                used = PLAN_USAGE_CONFIG["starter"]["limitMinutes"] - 250
                if used:
                    db.add(CcCallLog(tenant_id="reconcile-agent", vapi_call_id="reconcile-call",
                                     duration_seconds=used*60, duration=f"{used}m", status="booked", created_at=now))
                db.add(ServiceBalance(user_id=buyer.id, opening_tokens=1000, tokens_as_of=now, prepaid_cents=500))
                await db.commit()
                for service, field, before, units, cents in [
                    ("call_colleague", "minutes", 250, 100, 2000),
                    ("skybeak", "tokens", 1000, 500, 300),
                    ("marketplace", "prepaidCents", 500, 750, 750),
                ]:
                    with self.subTest(service=service):
                        invoice = Entry(action="invoice", customer="reconcile", service=service, cents=cents,
                                        source="test", reference=uuid4().hex, reason="Test invoice", request_id=uuid4().hex)
                        invoice_id = (await commit(invoice))["id"]
                        entry = invoice.model_copy(update=dict(action="topup", related=invoice_id, units=units,
                                                               reference=uuid4().hex, request_id=uuid4().hex,
                                                               expected_before=before))
                        db.expire_all()
                        check = await preview(entry, staff, db)
                        self.assertEqual((check["before"], check["after"]), (before, before+units))
                        await db.commit()
                        first, retry = await asyncio.gather(commit(entry), commit(entry))
                        self.assertEqual(first, retry)
                        stale = entry.model_copy(update=dict(request_id=uuid4().hex, related=None, reference=uuid4().hex))
                        with self.assertRaises(HTTPException) as conflict:
                            await commit(stale)
                        self.assertEqual(conflict.exception.status_code, 409)
                        customer = await db.get(User, "reconcile")
                        self.assertEqual((await my_balances(customer, db))[field], before+units)
                        analytics = await get_my_analytics(Response(), today, today, "UTC", "overview",
                                                           None, None, None, None, customer, db)
                        self.assertEqual(analytics["balances"][field], before+units)
                        billed = [r for r in await my_billing(customer, db) if r["service"]==service]
                        self.assertEqual(len(billed), 2)
                        receipt = next(r for r in billed if r["action"]=="topup")
                        self.assertEqual((receipt["id"], receipt["related"], receipt["units"], receipt["cents"]),
                                         (first["id"], invoice_id, units, cents))
                        self.assertEqual(next(r["cents"] for r in billed if r["id"]==invoice_id)-receipt["cents"], 0)
                        audit = await records(today, today, customer=customer.id, action="topup",
                                              service=service, staff=staff, db=db)
                        self.assertEqual([r["id"] for r in audit], [first["id"]])
                        self.assertEqual(await my_billing(await db.get(User, "other-buyer"), db), [])
                        await db.commit()

    async def test_isolation_aggregation_and_ledger(self):
        async with self.session_factory() as db:
            # Clean slate for idempotence if run with other tests sharing cluster DB.
            await db.execute(text("TRUNCATE usage_notification_deliveries, usage_alert_states, usage_notification_preferences, user_email_verifications, gateway_usage_logs, api_keys, usage_logs, configured_models, marketplace_products, developers, cc_archived_usage, cc_appointments, cc_call_logs, cc_tenants, service_balances, users CASCADE"))
            await db.commit()

            alice = User(id="u_alice", full_name="Alice", email="alice@test.local", role="user")
            bob = User(id="u_bob", full_name="Bob", email="bob@test.local", role="user")
            admin = User(id="u_admin", full_name="Admin", email="admin@test.local", role="admin")
            db.add_all([alice, bob, admin])
            await db.flush()
            db.add(ServiceBalance(user_id="u_alice", opening_tokens=1000, tokens_as_of=datetime(2026, 12, 1), prepaid_cents=2500))
            db.add(ServiceBalance(user_id="u_bob", opening_tokens=500, tokens_as_of=datetime(2026, 12, 1), prepaid_cents=900))

            # Base model catalog + user models
            if not await db.get(BaseModelCatalog, "base-1"):
                db.add(BaseModelCatalog(id="base-1", name="Base", category="general", base_hf_repo="mock/repo"))
            await db.flush()
            db.add(ConfiguredModel(id="m_alice_1", user_id="u_alice", name="Alice Model", base_model_id="base-1"))
            db.add(ConfiguredModel(id="m_bob_1", user_id="u_bob", name="Bob Model", base_model_id="base-1"))

            # Voice: Alice has TWO agents sharing one account allowance (starter default 350).
            t_a1 = CcTenant(id="t_a1", user_id="u_alice", business_name="Alice Main", plan_tier="starter", voice_persona={}, billing_cycle_anchor=datetime(2026, 12, 1))
            t_a2 = CcTenant(id="t_a2", user_id="u_alice", business_name="Alice Second", plan_tier="starter", voice_persona={}, billing_cycle_anchor=datetime(2026, 12, 1))
            t_b1 = CcTenant(id="t_b1", user_id="u_bob", business_name="Bob Agent", plan_tier="starter", voice_persona={}, billing_cycle_anchor=datetime(2026, 12, 1))
            db.add_all([t_a1, t_a2, t_b1])
            await db.flush()

            # Calls for Alice (includes real, simulated, missed, legacy duration, exact midnight exclusion)
            db.add_all([
                CcCallLog(id="c_a1", tenant_id="t_a1", vapi_call_id="v_1", duration="1m 05s", duration_seconds=65, status="booked", created_at=datetime(2026, 12, 10, 10, 0)),
                CcCallLog(id="c_a2", tenant_id="t_a2", vapi_call_id="v_2", duration="2m 00s", duration_seconds=60, status="transferred", created_at=datetime(2026, 12, 11, 12, 0)),
                CcCallLog(id="c_a3", tenant_id="t_a1", vapi_call_id="v_3", duration="0m 45s", duration_seconds=45, status="missed", created_at=datetime(2026, 12, 11, 14, 0)),
                CcCallLog(id="c_a_sim", tenant_id="t_a1", vapi_call_id="call_1234567890123", duration="1m 24s", duration_seconds=84, status="booked", created_at=datetime(2026, 12, 11, 15, 0)),
                CcCallLog(id="c_a_sim2", tenant_id="t_a1", vapi_call_id="v_sim2", summary="Live simulated call: test", duration="1m 00s", duration_seconds=60, status="booked", created_at=datetime(2026, 12, 11, 16, 0)),
                # Exact next midnight boundary (2026-12-13 00:00:00 UTC) must be EXCLUDED from [Dec 10..Dec 12]
                CcCallLog(id="c_a_edge", tenant_id="t_a1", vapi_call_id="v_edge", duration="1m 00s", duration_seconds=60, status="booked", created_at=datetime(2026, 12, 13, 0, 0)),
                # Bob's call
                CcCallLog(id="c_b1", tenant_id="t_b1", vapi_call_id="v_b1", duration="5m 00s", duration_seconds=300, status="booked", created_at=datetime(2026, 12, 10, 10, 0)),
            ])
            db.add(CcAppointment(id="ap_1", tenant_id="t_a1", client_name="C", client_phone="123", service_name="S", date_time="now", status="confirmed", created_at=datetime(2026, 12, 10, 10, 0)))
            db.add(CcArchivedUsage(id="arch_1", owner="u_alice", agent_id="deleted_t", minutes=-3, created_at=datetime(2026, 12, 10, 9, 0)))

            # SkyBeak UsageLog: owned model + deleted model + Bob's log
            db.add_all([
                UsageLog(user_id="u_alice", configured_model_id="m_alice_1", channel="web_chat", prompt_tokens=100, completion_tokens=50, latency_ms=200, status_code=200, created_at=datetime(2026, 12, 10, 11, 0)),
                UsageLog(user_id="u_alice", configured_model_id="m_deleted_1234", channel="external_api", prompt_tokens=40, completion_tokens=10, latency_ms=400, status_code=200, created_at=datetime(2026, 12, 11, 11, 0)),
                UsageLog(user_id="u_bob", configured_model_id="m_bob_1", channel="web_chat", prompt_tokens=999, completion_tokens=1, latency_ms=100, status_code=200, created_at=datetime(2026, 12, 10, 11, 0)),
            ])

            # Marketplace: Bob is SELLER (developer_id); Alice is BUYER (revoked key included!)
            dev_bob = Developer(id="dev_bob", developer_name="Bob Dev", email="bobdev@test.local", country="US", support_contact="help@test.local")
            prod = MarketplaceProduct(id="prod_1", slug="weather-api", developer_id="dev_bob", product_type="api", name="Weather API", category="Data", short_description="Weather", detailed_description="Weather API", base_url="https://example.com", status="Published")
            key_alice_revoked = ApiKey(id="k_alice_rev", user_id="u_alice", configured_model_id="m_alice_1", key_prefix="sb_live_rev...", key_hash="h_alice_rev", is_active=False)
            key_bob = ApiKey(id="k_bob", user_id="u_bob", configured_model_id="m_bob_1", key_prefix="sb_live_bob...", key_hash="h_bob", is_active=True)
            db.add_all([dev_bob, prod, key_alice_revoked, key_bob])
            await db.flush()

            db.add_all([
                GatewayUsageLog(product_id="prod_1", developer_id="dev_bob", customer_key_id="k_alice_rev", endpoint="/secret/path", method="GET", status_code=200, latency_ms=120, created_at=datetime(2026, 12, 10, 15, 0)),
                GatewayUsageLog(product_id="prod_1", developer_id="dev_bob", customer_key_id="k_alice_rev", endpoint="/secret/path", method="GET", status_code=429, latency_ms=80, created_at=datetime(2026, 12, 11, 15, 0)),
                GatewayUsageLog(product_id="prod_1", developer_id="dev_bob", customer_key_id="k_alice_rev", endpoint="/secret/path", method="GET", status_code=302, latency_ms=50, created_at=datetime(2026, 12, 11, 16, 0)),
                # Orphan/ambiguous key must be excluded
                GatewayUsageLog(product_id="prod_1", developer_id="dev_bob", customer_key_id="k_missing", endpoint="/x", method="GET", status_code=200, latency_ms=10, created_at=datetime(2026, 12, 10, 15, 0)),
            ])
            await db.commit()

            # Ops events ledger: topup/reserve/release excluded, settled usage included
            await db.execute(text("INSERT INTO ops_events (actor, action, customer, service, cents, request_id, reason, created_at) VALUES ('gw', 'topup', 'u_alice', 'marketplace', 5000, 'r_top', 'bank', '2026-12-10T09:00:00Z')"))
            res_id = await db.scalar(text("INSERT INTO ops_events (actor, action, customer, service, cents, request_id, reason, created_at) VALUES ('gw', 'reserve', 'u_alice', 'marketplace', 25, 'r_res1', 'weather-api', '2026-12-10T15:00:00Z') RETURNING id"))
            await db.execute(text("INSERT INTO ops_events (actor, action, customer, service, cents, related, request_id, created_at) VALUES ('gw', 'usage', 'u_alice', 'marketplace', 25, :rel, 'r_use1', '2026-12-10T15:00:01Z')"), {"rel": res_id})
            # Unattributed usage event
            await db.execute(text("INSERT INTO ops_events (actor, action, customer, service, cents, request_id, created_at) VALUES ('gw', 'usage', 'u_alice', 'marketplace', 10, 'r_use_unattr', '2026-12-11T15:00:01Z')"))
            # Released reservation must NOT be counted
            res2_id = await db.scalar(text("INSERT INTO ops_events (actor, action, customer, service, cents, request_id, reason, created_at) VALUES ('gw', 'reserve', 'u_alice', 'marketplace', 100, 'r_res2', 'weather-api', '2026-12-11T16:00:00Z') RETURNING id"))
            await db.execute(text("INSERT INTO ops_events (actor, action, customer, service, cents, related, request_id, created_at) VALUES ('gw', 'release', 'u_alice', 'marketplace', 100, :rel, 'r_rel2', '2026-12-11T16:00:01Z')"), {"rel": res2_id})
            await db.commit()

            resp = Response()
            snap = await get_my_analytics(
                response=resp,
                start=date(2026, 12, 10),
                end=date(2026, 12, 12),
                timezone_param="UTC",
                service="overview",
                agent_id=None,
                model_id=None,
                product_id=None,
                channel=None,
                user=alice,
                db=db,
            )
            self.assertEqual(resp.headers["Cache-Control"], "private, no-store")
            # Shared voice balance is 350 - (2 + 2 + 1 c_a_edge in cycle + 3 archived) = 342 (NOT 700!)
            self.assertEqual(snap["balances"]["minutesPlanLimit"], 350)
            self.assertEqual(snap["balances"]["minutes"], 342)
            self.assertEqual(snap["balances"]["tokens"], 800)  # 1000 - (150 + 50)
            self.assertEqual(snap["balances"]["prepaidCents"], 2500)

            # Voice metrics
            v = snap["voice"]
            self.assertEqual(v["totalCalls"], 3)  # excludes 2 simulated + 1 next-midnight edge
            self.assertEqual(v["simulatedExcludedCount"], 2)
            self.assertEqual(v["billedMinutes"], 4)  # 65s->2m, legacy 2m00s->2m, missed->0m
            self.assertEqual(v["bookedCalls"], 1)
            self.assertEqual(v["transferredCalls"], 1)
            self.assertEqual(v["appointmentsCount"], 1)
            self.assertEqual(v["archivedMinutesInPeriod"], 3)
            self.assertAlmostEqual(v["bookingConversion"], round(1 / 3, 4))

            # SkyBeak metrics (deleted model retained!)
            sb = snap["skybeak"]
            self.assertEqual(sb["recordedRequests"], 2)
            self.assertEqual(sb["totalTokens"], 200)
            self.assertIsNone(sb["successRate"])
            deleted_labels = [m["modelName"] for m in sb["byModel"] if m["isDeleted"]]
            self.assertEqual(len(deleted_labels), 1)
            self.assertTrue(deleted_labels[0].startswith("Deleted model ("))

            # Marketplace: buyer sees revoked key logs, raw endpoints absent, settled credits = 25 + 10 = 35
            mp = snap["marketplace"]
            self.assertEqual(mp["recordedRequests"], 3)
            self.assertEqual(mp["successfulRequests"], 1)
            self.assertEqual(mp["clientErrorRequests"], 1)
            self.assertEqual(mp["otherStatusRequests"], 1)
            self.assertEqual(mp["upstream429Requests"], 1)
            self.assertEqual(mp["consumedCents"], 35)
            self.assertEqual(mp["unattributedConsumedCents"], 10)
            self.assertNotIn("/secret/path", str(mp))

            # Bob is seller, NOT buyer: sees 0 marketplace requests!
            bob_snap = await get_my_analytics(
                response=Response(),
                start=date(2026, 12, 10),
                end=date(2026, 12, 12),
                timezone_param="UTC",
                service="marketplace",
                agent_id=None,
                model_id=None,
                product_id=None,
                channel=None,
                user=bob,
                db=db,
            )
            self.assertEqual(bob_snap["marketplace"]["recordedRequests"], 0)

            # Admin in customer console only sees their own (empty) data, even in dev mode!
            with patch.object(settings, "CC_ENVIRONMENT", "development"):
                admin_snap = await get_my_analytics(
                    response=Response(),
                    start=date(2026, 12, 10),
                    end=date(2026, 12, 12),
                    timezone_param="UTC",
                    service="overview",
                    agent_id=None,
                    model_id=None,
                    product_id=None,
                    channel=None,
                    user=admin,
                    db=db,
                )
            self.assertEqual(admin_snap["voice"]["totalCalls"], 0)
            self.assertEqual(admin_snap["skybeak"]["recordedRequests"], 0)

            # Foreign filter -> 404
            with self.assertRaises(HTTPException) as foreign:
                await get_my_analytics(
                    response=Response(),
                    start=date(2026, 12, 10),
                    end=date(2026, 12, 12),
                    timezone_param="UTC",
                    service="voice",
                    agent_id="t_b1",
                    model_id=None,
                    product_id=None,
                    channel=None,
                    user=alice,
                    db=db,
                )
            self.assertEqual(foreign.exception.status_code, 404)

            # Incompatible filter -> 422
            with self.assertRaises(HTTPException) as incompat:
                await get_my_analytics(
                    response=Response(),
                    start=date(2026, 12, 10),
                    end=date(2026, 12, 12),
                    timezone_param="UTC",
                    service="overview",
                    agent_id="t_a1",
                    model_id=None,
                    product_id=None,
                    channel=None,
                    user=alice,
                    db=db,
                )
            self.assertEqual(incompat.exception.status_code, 422)

            # Channel filter works on SkyBeak
            sb_ext = await get_my_analytics(
                response=Response(),
                start=date(2026, 12, 10),
                end=date(2026, 12, 12),
                timezone_param="UTC",
                service="skybeak",
                agent_id=None,
                model_id=None,
                product_id=None,
                channel="external_api",
                user=alice,
                db=db,
            )
            self.assertEqual(sb_ext["skybeak"]["recordedRequests"], 1)
            self.assertEqual(sb_ext["skybeak"]["totalTokens"], 50)

            # Missing/failing ops_events ledger degrades gracefully without breaking request analytics.
            orig_execute = db.execute

            async def failing_ops_execute(stmt, *args, **kwargs):
                if "ops_events" in str(stmt):
                    raise RuntimeError("simulated missing ops_events")
                return await orig_execute(stmt, *args, **kwargs)

            with patch.object(db, "execute", side_effect=failing_ops_execute):
                mp_no_ledger = await get_my_analytics(
                    response=Response(),
                    start=date(2026, 12, 10),
                    end=date(2026, 12, 12),
                    timezone_param="UTC",
                    service="marketplace",
                    agent_id=None,
                    model_id=None,
                    product_id=None,
                    channel=None,
                    user=alice,
                    db=db,
                )
            self.assertFalse(mp_no_ledger["availability"]["marketplaceLedger"])
            self.assertFalse(mp_no_ledger["marketplace"]["ledgerAvailable"])
            self.assertIsNone(mp_no_ledger["marketplace"]["consumedCents"])
            self.assertEqual(mp_no_ledger["marketplace"]["recordedRequests"], 3)
            self.assertEqual(mp_no_ledger["marketplace"]["successfulRequests"], 1)

    async def test_ensure_usage_analytics_schema_upgrades_existing_tables(self):
        from app.core.database import ensure_usage_analytics_schema

        async with self.engine.begin() as conn:
            # Simulate an existing DB created before migrations 014/015.
            await conn.execute(text("ALTER TABLE users DROP COLUMN IF EXISTS email_verified_at"))
            await conn.execute(text("ALTER TABLE cc_call_logs DROP COLUMN IF EXISTS direction"))
            await ensure_usage_analytics_schema(conn)

        async with self.session_factory() as db:
            db.add(User(id="u_upgrade", full_name="Upgrade", email="upgrade@test.local"))
            await db.commit()
            loaded = await db.get(User, "u_upgrade")
            self.assertIsNotNone(loaded)
            self.assertIsNone(loaded.email_verified_at)
            await db.execute(text("DELETE FROM users WHERE id = 'u_upgrade'"))
            await db.commit()
