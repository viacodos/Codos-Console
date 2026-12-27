import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException
from standardwebhooks.webhooks import Webhook
from sqlalchemy import select

from app.api.v1.call_colleague import compile_sandbox_config
from app.api.v1.voice_calls import _compute_call_duration_seconds, vapi_webhook_receiver
from app.api.v1.voice_common import _can_access_tenant, _get_tenant_monthly_credit_state
from app.api.v1.voice_billing import payment
from app.core.config import settings
from app.models.call_colleague import CcTenant
from app.models.user import User, UserServiceSubscription
from app.services.booking_tools import within_hours
from app.services.voice_usage import account_balance, cycle_start


def call(when, seconds, status="completed", identifier="live"):
    return SimpleNamespace(created_at=when, duration_seconds=seconds, duration=None,
                           id=identifier, status=status, summary="")


class UsageTests(unittest.TestCase):
    def test_short_month(self):
        anchor = datetime(2026, 1, 31, 10)
        self.assertEqual(cycle_start(anchor, datetime(2026, 3, 1)), datetime(2026, 2, 28, 10))
        self.assertEqual(cycle_start(anchor, datetime(2026, 3, 31, 10)), datetime(2026, 3, 31, 10))

    def test_pack_consumption_and_expiration(self):
        d = datetime(2026, 1, 1)
        packs = [SimpleNamespace(id=str(days), created_at=d, minutes=5,
                                 expires_at=d + timedelta(days=days)) for days in [90, 30]]
        calls = [call(d, 15 * 60), call(datetime(2026, 2, 1), 11 * 60)]
        result = account_balance(d, datetime(2026, 2, 2), 10, calls, packs)
        self.assertEqual(result["remainingMinutes"], 4)
        self.assertEqual(account_balance(d, datetime(2026, 4, 2), 10, calls, packs)["remainingMinutes"], 10)

    def test_simulated_failed_and_missed_are_free(self):
        d = datetime(2026, 1, 1)
        calls = [call(d, 60, "failed"), call(d, 55, "missed"), call(d, 0),
                 call(d, 120, identifier="call_1234567890123"), call(d, 61)]
        self.assertEqual(account_balance(d, d, 10, calls, [])["usedMinutes"], 2)
        self.assertEqual(_compute_call_duration_seconds({}), 0)
        self.assertEqual(_compute_call_duration_seconds({"durationSeconds": 60.1}), 61)

    def test_manual_email_match_is_not_ownership(self):
        self.assertFalse(_can_access_tenant(SimpleNamespace(user_id="another", email="a@b.com"),
                                            SimpleNamespace(id="self", email="a@b.com")))

    def test_business_hours(self):
        d = datetime(2026, 1, 1, 16)
        self.assertTrue(within_hours(d, d + timedelta(hours=1), (9, 0, 17, 0)))
        self.assertFalse(within_hours(d, d + timedelta(hours=2), (9, 0, 17, 0)))


class EndpointTests(unittest.IsolatedAsyncioTestCase):
    async def test_sandbox_does_not_return_secret(self):
        request = SimpleNamespace(client=SimpleNamespace(host="test"), json=AsyncMock(return_value={}))
        with patch.object(settings, "APP_PUBLIC_URL", "http://localhost"), patch.object(
            settings, "CC_ENVIRONMENT", "development"
        ), patch("app.api.v1.call_colleague.build_vapi_assistant_dto", return_value={"serverUrlSecret": "private"}):
            result = await compile_sandbox_config(request, SimpleNamespace(headers={}))
            self.assertNotIn("serverUrlSecret", result)

    async def test_invalid_payment(self):
        with patch("app.api.v1.voice_billing.configured", return_value=True), patch.object(
            settings, "CC_POLAR_WEBHOOK_SECRET", "test"
        ), self.assertRaises(HTTPException) as context:
            await payment(SimpleNamespace(body=AsyncMock(return_value=b"{}"), headers={}), None)
        self.assertEqual(context.exception.status_code, 401)


@unittest.skipUnless(os.getenv("CC_DISPOSABLE_DB") == "1" and
                     settings.DATABASE_URL.startswith("postgresql://cc_test@127.0.0.1:"),
                     "Requires isolated local test cluster")
class DatabaseTests(unittest.IsolatedAsyncioTestCase):
    async def test_signed_payments_and_call_replay(self):
        from app.core.database import AsyncSessionLocal, Base, engine
        from app.voice_worker import schedule
        from app.services.voice_limits import consume
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all, tables=[table for table in Base.metadata.sorted_tables if table.name != 'document_chunks'])
            for number in range(8, 12):
                sql = next(Path("migrations").glob(f"{number:03}_*.sql")).read_text(encoding="utf8")
                for statement in sql.split(";"):
                    if statement.strip():
                        await conn.exec_driver_sql(statement)
        self.addAsyncCleanup(engine.dispose)
        with patch.multiple(settings, CC_POLAR_TOKEN="test", CC_POLAR_WEBHOOK_SECRET="test",
                            VAPI_WEBHOOK_SECRET="test", CC_POLAR_PRODUCTS={"starter_monthly": "p", "recharge_100": "r"}):
            async with AsyncSessionLocal() as db:
                db.add(User(id="customer", email="customer@example.test", full_name="Customer"))
                await db.commit()
                db.add(UserServiceSubscription(user_id="customer", service_type="call_colleague",
                                               plan="starter", status="pending_billing"))
                for name in ("a", "b"):
                    db.add(CcTenant(id=name, user_id="customer", business_name=name,
                                    email="customer@example.test", voice_persona={}, vapi_assistant_id=name))
                await db.commit()
                now = datetime.now(timezone.utc)
                for kind, sku in [("subscription.active", "p"), ("order.paid", "r")]:
                    data = {"id": sku, "product_id": sku, "customer": {"external_id": "customer"},
                            "metadata": {"cc_agent": "b"}, "status": "active",
                            "current_period_start": (now - timedelta(days=1)).isoformat(),
                            "current_period_end": (now + timedelta(days=29)).isoformat()}
                    raw = json.dumps({"type": kind, "timestamp": now.isoformat(), "data": data})
                    for suffix in ("1", "2"):
                        key = sku + suffix
                        headers = {"webhook-id": key, "webhook-timestamp": str(int(now.timestamp())),
                                   "webhook-signature": Webhook(b"test").sign(key, now, raw)}
                        await payment(SimpleNamespace(headers=headers, body=AsyncMock(return_value=raw.encode())), db)
                report = {"message": {"type": "end-of-call-report", "durationSeconds": 61,
                                      "call": {"id": "real-call", "assistantId": "a"}}}
                for _ in range(2):
                    await vapi_webhook_receiver(request=SimpleNamespace(json=AsyncMock(return_value=report)),
                                                x_vapi_secret="test", db=db)
                result = await _get_tenant_monthly_credit_state(db, await db.get(CcTenant, "b"))
                self.assertEqual(result["remainingMinutes"], 448)
                from app.api.v1.call_colleague import _provision_agent_for_user
                customer = await db.get(User, "customer")
                with patch("app.api.v1.call_colleague.create_vapi_assistant",
                           AsyncMock(return_value={"id": "provisioned"})) as create, patch(
                    "app.api.v1.call_colleague.bind_vapi_phone_number",
                    AsyncMock(return_value={"id": "line", "number": "+15551234567"})
                ):
                    for _ in range(2):
                        await _provision_agent_for_user(db, customer, {"businessName": "Studio", "planTier": "enterprise"})
                    create.assert_awaited_once()
                    self.assertEqual((await db.get(CcTenant, "provisioned")).plan_tier, "starter")
                from app.api.v1.voice_appointments import update_appointment, AppointmentPatchRequest
                from app.models.call_colleague import CcAppointment
                from app.services import booking_tools
                from app.api.v1.voice_common import _find_tenant
                tenant = await _find_tenant(db, agent_id="a")
                tenant.timezone = "UTC"
                await db.commit()
                day = (datetime.now() + timedelta(days=7)).strftime("%Y-%m-%d")
                args = {"clientName": "Test", "clientPhone": "+15551234567", "serviceName": "Visit",
                        "date": day, "time": "11:00 AM", "smsConsent": True}
                result = await booking_tools.book_appointment(db, tenant, args, {})
                self.assertTrue(result["success"], result)
                self.assertFalse((await booking_tools.book_appointment(db, tenant, args, {}))["success"])
                appointment = await db.scalar(select(CcAppointment))
                self.assertEqual(appointment.reminder_state, "pending")
                await update_appointment(appointment.id, AppointmentPatchRequest(dateTime=day + "T14:00"), db, customer)
                self.assertEqual(appointment.starts_utc.hour, 14)
                await update_appointment(appointment.id, AppointmentPatchRequest(status="cancelled"), db, customer)
                self.assertEqual(appointment.status, "cancelled")
        await schedule()
        await schedule()
        await consume("test", "a", 1, 3600)
        with self.assertRaises(HTTPException):
            await consume("test", "a", 1, 3600)
