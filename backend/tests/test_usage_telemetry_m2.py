"""Milestone 2 tests: non-billing telemetry ingestion, deduplication, and coverage-aware rates."""

from datetime import date, datetime, timezone
import os
from pathlib import Path
import unittest

from fastapi import Response
from sqlalchemy import text

from app.api.v1.analytics import get_my_analytics
from app.api.v1.skybeak import _record_skybeak_failure
from app.api.v1.voice_calls import _backfill_null_telemetry, _extract_call_telemetry
from app.api.gateway import _record_gateway_rejection
from app.core.config import settings
from app.models.call_colleague import CcCallLog, CcTenant
from app.models.marketplace import Developer, GatewayRejectionLog, GatewayUsageLog, MarketplaceProduct
from app.models.skybeak import ApiKey, BaseModelCatalog, ConfiguredModel, SkyBeakFailureLog, UsageLog
from app.models.usage_notifications import AnalyticsMetricCoverage
from app.models.user import ServiceBalance, User
from app.services.voice_usage import _compute_call_billed_minutes


class VoiceTelemetryUnitTests(unittest.TestCase):
    def test_extract_and_backfill_preserves_unknown_and_billing(self):
        t_in = _extract_call_telemetry(
            {
                "type": "inboundPhoneCall",
                "startedAt": "2026-12-15T10:00:00Z",
                "answeredAt": "2026-12-15T10:00:04Z",
                "endedAt": "2026-12-15T10:01:05Z",
                "endedReason": "assistant-forwarded-call",
            },
            source="webhook",
        )
        self.assertEqual(t_in["direction"], "inbound")
        self.assertTrue(t_in["transfer_attempted"])
        self.assertTrue(t_in["transfer_completed"])
        self.assertEqual(t_in["outcome_source"], "webhook")

        # Unknown type & reason stay None (never guessed)
        t_unk = _extract_call_telemetry({"type": "mystery"}, source="vapi_sync")
        self.assertIsNone(t_unk["direction"])
        self.assertIsNone(t_unk["transfer_attempted"])
        self.assertIsNone(t_unk["transfer_completed"])

        # Backfill fills NULL telemetry without touching billing fields
        row = CcCallLog(
            id="c1",
            tenant_id="t1",
            duration="1m 05s",
            duration_seconds=65,
            billed_minutes=2,
            status="completed",
        )
        before_billed = _compute_call_billed_minutes(row)
        self.assertTrue(_backfill_null_telemetry(row, t_in))
        self.assertFalse(_backfill_null_telemetry(row, t_in))  # idempotent
        self.assertEqual(_compute_call_billed_minutes(row), before_billed)
        self.assertEqual(row.billed_minutes, 2)


@unittest.skipUnless(
    os.getenv("CC_DISPOSABLE_DB") == "1"
    and settings.DATABASE_URL.startswith("postgresql://cc_test@127.0.0.1:"),
    "Requires disposable loopback PostgreSQL cluster",
)
class TelemetryM2PostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from app.core.database import AsyncSessionLocal, Base, engine

        self.addAsyncCleanup(engine.dispose)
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
            await raw.driver_connection.execute(
                Path("migrations/015_usage_analytics_telemetry.sql").read_text(encoding="utf-8-sig")
            )

    async def asyncTearDown(self):
        async with self.session_factory() as db:
            await db.execute(
                text(
                    "TRUNCATE analytics_metric_coverage, gateway_rejection_logs, skybeak_failure_logs, "
                    "gateway_usage_logs, api_keys, usage_logs, configured_models, marketplace_products, "
                    "developers, cc_call_logs, cc_tenants, service_balances, users CASCADE"
                )
            )
            await db.commit()

    async def test_coverage_dedup_and_billing_parity(self):
        async with self.session_factory() as db:
            await db.execute(
                text(
                    "TRUNCATE analytics_metric_coverage, gateway_rejection_logs, skybeak_failure_logs, "
                    "gateway_usage_logs, api_keys, usage_logs, configured_models, marketplace_products, "
                    "developers, cc_call_logs, cc_tenants, service_balances, users CASCADE"
                )
            )
            user = User(id="u_m2", full_name="M2 User", email="m2@test.local")
            db.add(user)
            await db.flush()
            db.add(ServiceBalance(user_id="u_m2", opening_tokens=500, tokens_as_of=datetime(2026, 12, 1), prepaid_cents=1000))
            if not await db.get(BaseModelCatalog, "base-1"):
                db.add(BaseModelCatalog(id="base-1", name="Base", category="general", base_hf_repo="mock/repo"))
            await db.flush()
            db.add(ConfiguredModel(id="m_m2", user_id="u_m2", name="M2 Model", base_model_id="base-1"))
            db.add(CcTenant(id="t_m2", user_id="u_m2", business_name="M2 Agent", plan_tier="starter", voice_persona={}, billing_cycle_anchor=datetime(2026, 12, 1)))
            dev = Developer(id="dev_m2", developer_name="Dev", email="devm2@test.local", country="US", support_contact="s@test.local")
            prod = MarketplaceProduct(id="p_m2", slug="m2-api", developer_id="dev_m2", product_type="api", name="M2 API", category="Data", short_description="d", detailed_description="d", base_url="https://example.com", status="Published")
            key = ApiKey(id="k_m2", user_id="u_m2", configured_model_id="m_m2", key_prefix="sb_live_m2...", key_hash="h_m2", is_active=True)
            db.add_all([dev, prod, key])
            await db.flush()

            # Coverage starts on 2026-12-15 (partial period inside Dec 10..Dec 16)
            cov_start = datetime(2026, 12, 15, 0, 0, tzinfo=timezone.utc)
            db.add_all([
                AnalyticsMetricCoverage(metric_key="voice_direction", tracking_started_at=cov_start, known_gaps=[]),
                AnalyticsMetricCoverage(metric_key="skybeak_failures", tracking_started_at=cov_start, known_gaps=[]),
                AnalyticsMetricCoverage(metric_key="gateway_rejections", tracking_started_at=cov_start, known_gaps=[]),
            ])

            # Voice calls: 1 pre-coverage (must NOT affect direction/answer rates), 3 covered
            db.add_all([
                CcCallLog(id="v_pre", tenant_id="t_m2", vapi_call_id="v_pre", duration="1m 00s", duration_seconds=60, status="completed", created_at=datetime(2026, 12, 12, 10, 0)),
                CcCallLog(id="v_in_ans", tenant_id="t_m2", vapi_call_id="v_in_ans", duration="1m 00s", duration_seconds=60, status="completed", direction="inbound", started_at=datetime(2026, 12, 15, 9, 0), answered_at=datetime(2026, 12, 15, 9, 0, 2), transfer_attempted=True, transfer_completed=True, created_at=datetime(2026, 12, 15, 9, 1)),
                CcCallLog(id="v_in_miss", tenant_id="t_m2", vapi_call_id="v_in_miss", duration="0m 00s", duration_seconds=0, status="missed", direction="inbound", end_reason="customer-did-not-answer", started_at=datetime(2026, 12, 15, 10, 0), created_at=datetime(2026, 12, 15, 10, 1)),
                CcCallLog(id="v_out_unk", tenant_id="t_m2", vapi_call_id="v_out_unk", duration="1m 00s", duration_seconds=60, status="completed", direction="outbound", transfer_attempted=True, transfer_completed=False, started_at=datetime(2026, 12, 15, 11, 0), created_at=datetime(2026, 12, 15, 11, 1)),
            ])

            # SkyBeak: 1 pre-coverage success (excluded from covered rate!), 1 covered success, 1 covered failure
            db.add_all([
                UsageLog(request_id="sb_pre", user_id="u_m2", configured_model_id="m_m2", channel="web_chat", prompt_tokens=10, completion_tokens=10, latency_ms=100, status_code=200, created_at=datetime(2026, 12, 12, 10, 0)),
                UsageLog(request_id="sb_ok", user_id="u_m2", configured_model_id="m_m2", channel="web_chat", prompt_tokens=20, completion_tokens=30, latency_ms=120, status_code=200, created_at=datetime(2026, 12, 15, 10, 0)),
            ])
            await db.commit()

            # Attempt duplicate failure with SAME request_id as sb_ok -> must be ignored!
            await _record_skybeak_failure(
                db, request_id="sb_ok", user_id="u_m2", configured_model_id="m_m2", channel="web_chat", status_code=500, latency_ms=50
            )
            # Genuine failure
            db.add(SkyBeakFailureLog(request_id="sb_fail", user_id="u_m2", configured_model_id="m_m2", channel="web_chat", error_category="insufficient_tokens", status_code=402, latency_ms=15, created_at=datetime(2026, 12, 15, 11, 0)))

            # Gateway: 1 proxied upstream 429 (NOT a local rejection), 1 local 402 rejection
            db.add(GatewayUsageLog(request_id="gw_up429", product_id="p_m2", developer_id="dev_m2", customer_key_id="k_m2", endpoint="/a", method="GET", status_code=429, latency_ms=80, created_at=datetime(2026, 12, 15, 12, 0)))
            await db.commit()

            # Duplicate rejection with same request_id as proxied request -> ignored!
            await _record_gateway_rejection(
                db, request_id="gw_up429", user_id="u_m2", customer_key_id="k_m2", product_id="p_m2", status_code=429, latency_ms=10
            )
            # Real local rejection
            db.add(GatewayRejectionLog(request_id="gw_rej402", user_id="u_m2", customer_key_id="k_m2", product_id="p_m2", rejection_category="insufficient_balance", status_code=402, latency_ms=5, created_at=datetime(2026, 12, 15, 13, 0)))
            await db.commit()

            snap = await get_my_analytics(
                response=Response(),
                start=date(2026, 12, 10),
                end=date(2026, 12, 16),
                timezone_param="UTC",
                service="overview",
                agent_id=None,
                model_id=None,
                product_id=None,
                channel=None,
                user=user,
                db=db,
            )

            # Voice partial coverage checks
            v = snap["voice"]
            self.assertEqual(v["directionCoverage"]["status"], "partial")
            self.assertEqual(v["directionCoverage"]["coveredStart"], "2026-12-15")
            self.assertEqual(v["inboundCalls"], 2)
            self.assertEqual(v["outboundCalls"], 1)
            self.assertEqual(v["confirmedAnsweredInboundCalls"], 1)
            self.assertEqual(v["confirmedMissedInboundCalls"], 1)
            self.assertEqual(v["answerRate"], 0.5)
            self.assertEqual(v["missedRate"], 0.5)
            self.assertEqual(v["transferAttemptedCalls"], 2)
            self.assertEqual(v["transferCompletedCalls"], 1)
            self.assertEqual(v["transferCompletionRate"], 0.5)

            # SkyBeak partial coverage checks: 1 covered success / (1 covered success + 1 covered failure) = 0.5
            # (pre-coverage sb_pre is excluded from rate, while STILL included in total tokens & balance!)
            sb = snap["skybeak"]
            self.assertEqual(sb["failureCoverage"]["status"], "partial")
            self.assertEqual(sb["totalTokens"], 70)  # 20 + 50 unchanged
            self.assertEqual(snap["balances"]["tokens"], 430)  # 500 - 70 unchanged
            self.assertEqual(sb["failedRequests"], 1)
            self.assertEqual(sb["successRate"], 0.5)
            self.assertEqual(sb["failureCategories"], {"insufficient_tokens": 1})

            # Gateway rejections kept distinct from upstream 429
            mp = snap["marketplace"]
            self.assertEqual(mp["rejectionCoverage"]["status"], "partial")
            self.assertEqual(mp["upstream429Requests"], 1)
            self.assertEqual(mp["gatewayRejectionsTotal"], 1)
            self.assertEqual(mp["rejectionsByCategory"], {"insufficient_balance": 1})
