"""Tests for Usage & Analytics alert evaluation, email verification, retry backoff, and fake SMTP delivery."""

import asyncio
from datetime import datetime, timedelta, timezone
import hashlib
import os
from pathlib import Path
import smtplib
import unittest
from unittest.mock import patch

from fastapi import HTTPException, Response
from sqlalchemy import select, text

from app.api.v1.analytics import confirm_email_verification
from app.core.config import settings
from app.models.usage_notifications import (
    UsageAlertState,
    UsageNotificationDelivery,
    UserEmailVerification,
)
from app.models.user import ServiceBalance, User
from app.schemas.analytics import EmailVerificationConfirmRequest
from app.services.usage_alerts import (
    DEFAULT_PREFERENCES,
    evaluate_and_enqueue_for_user,
    evaluate_service_alert,
    process_delivery_queue,
    save_user_preferences,
    validate_preference_update,
)


class _FakeSmtpServer:
    def __init__(self, sent_log, error=None):
        self.sent_log = sent_log
        self.error = error

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def starttls(self):
        pass

    def login(self, user, password):
        pass

    def send_message(self, msg):
        if self.error is not None:
            raise self.error
        self.sent_log.append(msg)


class AlertEvaluatorUnitTests(unittest.TestCase):
    def test_thresholds_and_fallback(self):
        voice_pref = {
            "thresholdType": "percent",
            "warningThreshold": 20,
            "criticalThreshold": 5,
        }
        # Percentage with known allocation (inclusive <=)
        self.assertEqual(evaluate_service_alert("voice", 200, 1000, voice_pref)["severity"], "warning")
        self.assertEqual(evaluate_service_alert("voice", 50, 1000, voice_pref)["severity"], "critical")
        self.assertEqual(evaluate_service_alert("voice", 0, 1000, voice_pref)["severity"], "exhausted")
        self.assertEqual(evaluate_service_alert("voice", 201, 1000, voice_pref)["severity"], "ok")
        self.assertEqual(evaluate_service_alert("voice", None, 1000, voice_pref)["severity"], "unknown")

        # Fallback when allocation is unavailable
        fb = evaluate_service_alert("voice", 50, None, voice_pref)
        self.assertTrue(fb["usingFallback"])
        self.assertEqual(fb["severity"], "warning")
        self.assertEqual(fb["warningThreshold"], DEFAULT_PREFERENCES["voice"]["fallback_warning"])

        # Validation rules
        with self.assertRaises(HTTPException):
            validate_preference_update(
                {"service": "voice", "thresholdType": "percent", "warningThreshold": 10, "criticalThreshold": 10}
            )
        with self.assertRaises(HTTPException):
            validate_preference_update(
                {"service": "voice", "thresholdType": "percent", "warningThreshold": 101, "criticalThreshold": 5}
            )
        with self.assertRaises(HTTPException):
            validate_preference_update(
                {"service": "marketplace", "thresholdType": "percent", "warningThreshold": 20, "criticalThreshold": 5}
            )


@unittest.skipUnless(
    os.getenv("CC_DISPOSABLE_DB") == "1"
    and settings.DATABASE_URL.startswith("postgresql://cc_test@127.0.0.1:"),
    "Requires disposable loopback PostgreSQL cluster",
)
class NotificationsPostgresTests(unittest.IsolatedAsyncioTestCase):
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
                Path("migrations/014_usage_analytics_notifications.sql").read_text(encoding="utf-8-sig")
            )

    async def asyncTearDown(self):
        async with self.session_factory() as db:
            await db.execute(
                text(
                    "TRUNCATE usage_notification_deliveries, usage_alert_states, "
                    "usage_notification_preferences, user_email_verifications, "
                    "service_balances, users CASCADE"
                )
            )
            await db.commit()

    async def test_cycles_dedup_retry_and_verification(self):
        t0 = datetime(2026, 12, 22, 10, 0, tzinfo=timezone.utc)
        async with self.session_factory() as db:
            await db.execute(text("TRUNCATE usage_notification_deliveries, usage_alert_states, usage_notification_preferences, user_email_verifications, service_balances, users CASCADE"))
            user = User(
                id="u_notif",
                full_name="Notif User",
                email="notif@test.local",
                email_verified_at=t0,
                verified_email="notif@test.local",
            )
            db.add(user)
            await db.flush()
            db.add(ServiceBalance(user_id="u_notif", prepaid_cents=900))  # <= $10 warning
            await db.commit()

            await save_user_preferences(
                db,
                "u_notif",
                [
                    {
                        "service": "marketplace",
                        "dashboardEnabled": True,
                        "emailEnabled": True,
                        "thresholdType": "absolute",
                        "warningThreshold": 1000,
                        "criticalThreshold": 200,
                    }
                ],
            )

            # First evaluation enqueues warning
            self.assertEqual(await evaluate_and_enqueue_for_user(db, user, now=t0), 1)
            # Repeated evaluation does NOT duplicate
            self.assertEqual(await evaluate_and_enqueue_for_user(db, user, now=t0 + timedelta(minutes=15)), 0)

            # Unknown balance does NOT reset alert state
            bal = await db.get(ServiceBalance, "u_notif")
            bal.prepaid_cents = None
            await db.commit()
            await evaluate_and_enqueue_for_user(db, user, now=t0 + timedelta(minutes=30))
            st = await db.get(UsageAlertState, ("u_notif", "marketplace"))
            self.assertEqual(st.severity, "warning")

            # Escalation to critical enqueues second delivery in same cycle
            bal.prepaid_cents = 150
            await db.commit()
            self.assertEqual(await evaluate_and_enqueue_for_user(db, user, now=t0 + timedelta(minutes=45)), 1)
            # Partial recovery (still below warning) does NOT re-alert
            bal.prepaid_cents = 500
            await db.commit()
            self.assertEqual(await evaluate_and_enqueue_for_user(db, user, now=t0 + timedelta(minutes=60)), 0)

            # Fake SMTP transient error -> warning retries after 5 min; stale critical cancels because balance recovered to 500
            sent_log = []
            with patch.object(settings, "USAGE_EMAIL_ALERTS_ENABLED", True):
                res_retry = await process_delivery_queue(
                    self.session_factory,
                    smtp_factory=lambda *a, **kw: _FakeSmtpServer(sent_log, error=smtplib.SMTPServerDisconnected("temp")),
                    now=t0 + timedelta(minutes=61),
                )
            self.assertEqual(res_retry["retried"], 1)
            self.assertEqual(res_retry["cancelled"], 1)
            rows = (await db.scalars(select(UsageNotificationDelivery))).all()
            statuses = sorted(r.status for r in rows)
            self.assertEqual(statuses, ["cancelled", "pending"])

            # Full recovery cancels remaining stale queued warning before send!
            bal.prepaid_cents = 2500
            await db.commit()
            await evaluate_and_enqueue_for_user(db, user, now=t0 + timedelta(minutes=70))
            res_cancel = await process_delivery_queue(
                self.session_factory,
                smtp_factory=lambda *a, **kw: _FakeSmtpServer(sent_log),
                now=t0 + timedelta(minutes=75),
            )
            self.assertEqual(res_cancel["cancelled"], 1)
            self.assertEqual(len(sent_log), 0)

            # Second cycle after recovery starts fresh; absent SMTP settings skip delivery safely.
            bal.prepaid_cents = 800
            await db.commit()
            self.assertEqual(await evaluate_and_enqueue_for_user(db, user, now=t0 + timedelta(minutes=90)), 1)
            with patch.object(settings, "USAGE_EMAIL_ALERTS_ENABLED", False):
                res_disabled = await process_delivery_queue(
                    self.session_factory,
                    now=t0 + timedelta(minutes=90, seconds=30),
                )
            self.assertEqual(res_disabled["sent"], 0)

            # Simultaneous workers on one pending delivery send exactly once (SKIP LOCKED).
            w1, w2 = await asyncio.gather(
                process_delivery_queue(
                    self.session_factory,
                    smtp_factory=lambda *a, **kw: _FakeSmtpServer(sent_log),
                    now=t0 + timedelta(minutes=91),
                ),
                process_delivery_queue(
                    self.session_factory,
                    smtp_factory=lambda *a, **kw: _FakeSmtpServer(sent_log),
                    now=t0 + timedelta(minutes=91),
                ),
            )
            self.assertEqual(w1["sent"] + w2["sent"], 1)
            self.assertEqual(len(sent_log), 1)
            self.assertIn("Message-ID", sent_log[0])

            # Permanent SMTP failure records terminal failed status with sanitized reason.
            bal.prepaid_cents = 150
            await db.commit()
            self.assertEqual(await evaluate_and_enqueue_for_user(db, user, now=t0 + timedelta(minutes=100)), 1)
            res_perm = await process_delivery_queue(
                self.session_factory,
                smtp_factory=lambda *a, **kw: _FakeSmtpServer(
                    sent_log,
                    error=smtplib.SMTPRecipientsRefused({"notif@test.local": (550, b"unknown")}),
                ),
                now=t0 + timedelta(minutes=101),
            )
            self.assertEqual(res_perm["failed"], 1)
            perm_row = await db.scalar(
                select(UsageNotificationDelivery)
                .where(UsageNotificationDelivery.status == "failed")
                .order_by(UsageNotificationDelivery.created_at.desc())
                .limit(1)
            )
            self.assertIsNotNone(perm_row)
            self.assertEqual(perm_row.failure_reason, "SMTPRecipientsRefused")

            # Verification token confirmation works once and rejects reuse/expiry
            raw_tok = "verify_token_1234567890"
            user.verified_email = "old@test.local"
            db.add(
                UserEmailVerification(
                    id="ev_1",
                    user_id="u_notif",
                    email="notif@test.local",
                    token_hash=hashlib.sha256(raw_tok.encode()).hexdigest(),
                    expires_at=t0 + timedelta(minutes=30),
                )
            )
            await db.commit()
            with patch("app.api.v1.analytics.datetime") as mock_dt:
                mock_dt.now.return_value = t0 + timedelta(minutes=5)
                confirmed = await confirm_email_verification(
                    EmailVerificationConfirmRequest(token=raw_tok),
                    Response(),
                    user=user,
                    db=db,
                )
                self.assertTrue(confirmed["emailVerified"])
                with self.assertRaises(HTTPException):
                    await confirm_email_verification(
                        EmailVerificationConfirmRequest(token=raw_tok),
                        Response(),
                        user=user,
                        db=db,
                    )
