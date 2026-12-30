"""Unit and disposable PostgreSQL tests for customer auth rate limiting."""
import os
import unittest
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException
from sqlalchemy import func, select, text
from starlette.requests import Request

from app.core.config import settings
from app.main import app
from app.models.call_colleague import CcRateBucket
from app.models.user import User
from app.services import auth_rate_limit


def _make_request(
    *, client_host: str = "203.0.113.10", headers: list[tuple[bytes, bytes]] | None = None
) -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/auth/login",
            "headers": headers or [],
            "client": (client_host, 12345),
        }
    )


class AuthRateLimitUnitTests(unittest.IsolatedAsyncioTestCase):
    def test_get_auth_client_ip_only_trusts_forwarded_headers_on_vercel(self):
        req = _make_request(
            client_host="10.0.0.5",
            headers=[
                (b"x-vercel-forwarded-for", b"198.51.100.24, 10.0.0.1"),
                (b"x-forwarded-for", b"192.0.2.55"),
            ],
        )
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("VERCEL", None)
            self.assertEqual(auth_rate_limit.get_auth_client_ip(req), "10.0.0.5")

        with patch.dict(os.environ, {"VERCEL": "1"}, clear=False):
            self.assertEqual(auth_rate_limit.get_auth_client_ip(req), "198.51.100.24")

        fallback_req = _make_request(
            client_host="10.0.0.5",
            headers=[(b"x-forwarded-for", b"192.0.2.55, 10.0.0.1")],
        )
        with patch.dict(os.environ, {"VERCEL": "1"}, clear=False):
            self.assertEqual(
                auth_rate_limit.get_auth_client_ip(fallback_req), "192.0.2.55"
            )

    async def test_enforce_login_rate_limit_scopes_and_429_message(self):
        req = _make_request(client_host="203.0.113.10")
        mock_consume = AsyncMock(return_value=5)
        with patch("app.services.auth_rate_limit.consume", new=mock_consume):
            await auth_rate_limit.enforce_login_rate_limit(req, "  USER@Example.COM ")

        self.assertEqual(
            mock_consume.await_args_list[0].args,
            (
                "auth-login-ip",
                "203.0.113.10",
                auth_rate_limit.LOGIN_IP_MAX,
                auth_rate_limit.LOGIN_WINDOW_SECONDS,
            ),
        )
        self.assertEqual(
            mock_consume.await_args_list[1].args,
            (
                "auth-login-email",
                "user@example.com",
                auth_rate_limit.LOGIN_EMAIL_MAX,
                auth_rate_limit.LOGIN_WINDOW_SECONDS,
            ),
        )

        limited = AsyncMock(
            side_effect=[
                5,
                HTTPException(
                    429, "Request limit reached", headers={"Retry-After": "123"}
                ),
            ]
        )
        with patch("app.services.auth_rate_limit.consume", new=limited):
            with self.assertRaises(HTTPException) as ctx:
                await auth_rate_limit.enforce_login_rate_limit(req, "user@example.com")
        self.assertEqual(ctx.exception.status_code, 429)
        self.assertEqual(ctx.exception.headers.get("Retry-After"), "123")
        self.assertIn("sign-in attempts", ctx.exception.detail)

    async def test_enforce_signup_rate_limit_scopes_and_429_message(self):
        req = _make_request(client_host="203.0.113.11")
        mock_consume = AsyncMock(return_value=2)
        with patch("app.services.auth_rate_limit.consume", new=mock_consume):
            await auth_rate_limit.enforce_signup_rate_limit(req, " New@Example.COM ")

        self.assertEqual(
            mock_consume.await_args_list[0].args,
            (
                "auth-signup-ip",
                "203.0.113.11",
                auth_rate_limit.SIGNUP_IP_MAX,
                auth_rate_limit.SIGNUP_WINDOW_SECONDS,
            ),
        )
        self.assertEqual(
            mock_consume.await_args_list[1].args,
            (
                "auth-signup-email",
                "new@example.com",
                auth_rate_limit.SIGNUP_EMAIL_MAX,
                auth_rate_limit.SIGNUP_WINDOW_SECONDS,
            ),
        )

        limited = AsyncMock(
            side_effect=HTTPException(
                429, "Request limit reached", headers={"Retry-After": "456"}
            )
        )
        with patch("app.services.auth_rate_limit.consume", new=limited):
            with self.assertRaises(HTTPException) as ctx:
                await auth_rate_limit.enforce_signup_rate_limit(req, "new@example.com")
        self.assertEqual(ctx.exception.status_code, 429)
        self.assertEqual(ctx.exception.headers.get("Retry-After"), "456")
        self.assertIn("account creation attempts", ctx.exception.detail)


@unittest.skipUnless(
    os.getenv("CC_DISPOSABLE_DB") == "1"
    and settings.DATABASE_URL.startswith("postgresql://cc_test@127.0.0.1:"),
    "Disposable database only",
)
class AuthRateLimitPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from app.core.database import Base, engine

        self.addAsyncCleanup(engine.dispose)
        async with engine.begin() as conn:
            await conn.run_sync(
                Base.metadata.create_all,
                tables=[
                    table
                    for table in Base.metadata.sorted_tables
                    if table.name != "document_chunks"
                ],
            )
            await conn.execute(
                text(
                    "TRUNCATE TABLE cc_rate_buckets, user_service_subscriptions, users "
                    "RESTART IDENTITY CASCADE"
                )
            )

    async def test_login_per_email_lockout_persists_in_cc_rate_buckets(self):
        from app.core.database import AsyncSessionLocal

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://localhost:3000"
        ) as client:
            for _ in range(auth_rate_limit.LOGIN_EMAIL_MAX):
                res = await client.post(
                    "/api/v1/auth/login",
                    json={"email": "victim@example.com", "password": "wrong-password"},
                )
                self.assertEqual(res.status_code, 401)

            blocked = await client.post(
                "/api/v1/auth/login",
                json={"email": "VICTIM@example.com", "password": "wrong-password"},
            )
            self.assertEqual(blocked.status_code, 429)
            self.assertTrue(int(blocked.headers.get("Retry-After", "0")) > 0)

        async with AsyncSessionLocal() as db:
            bucket_count = await db.scalar(select(func.count(CcRateBucket.id)))
            self.assertGreaterEqual(int(bucket_count or 0), 2)

    async def test_login_per_ip_limit_blocks_across_distinct_emails(self):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://localhost:3000"
        ) as client:
            for i in range(auth_rate_limit.LOGIN_IP_MAX):
                res = await client.post(
                    "/api/v1/auth/login",
                    json={"email": f"user-{i}@example.com", "password": "wrong-password"},
                )
                self.assertEqual(res.status_code, 401)

            blocked = await client.post(
                "/api/v1/auth/login",
                json={"email": "fresh-email@example.com", "password": "wrong-password"},
            )
            self.assertEqual(blocked.status_code, 429)
            self.assertTrue(int(blocked.headers.get("Retry-After", "0")) > 0)

    async def test_register_and_signup_share_signup_limits(self):
        from app.core.database import AsyncSessionLocal

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://localhost:3000"
        ) as client:
            # Per-email limit: 3 attempts for same email -> 4th blocked with 429.
            for attempt in range(auth_rate_limit.SIGNUP_EMAIL_MAX):
                endpoint = "/api/v1/auth/register" if attempt % 2 == 0 else "/api/v1/auth/signup"
                res = await client.post(
                    endpoint,
                    json={
                        "full_name": "Signup Tester",
                        "email": "repeat@example.com",
                        "password": "securepassword123",
                        "country": "US",
                        "contact_number": "+14155550100",
                    },
                )
                self.assertIn(res.status_code, (201, 409))

            blocked_email = await client.post(
                "/api/v1/auth/signup",
                json={
                    "full_name": "Signup Tester",
                    "email": "REPEAT@example.com",
                    "password": "securepassword123",
                    "country": "US",
                    "contact_number": "+14155550100",
                },
            )
            self.assertEqual(blocked_email.status_code, 429)
            self.assertTrue(int(blocked_email.headers.get("Retry-After", "0")) > 0)

        # Reset buckets and test per-IP limit across distinct emails.
        async with AsyncSessionLocal.begin() as db:
            await db.execute(text("TRUNCATE TABLE cc_rate_buckets, users RESTART IDENTITY CASCADE"))

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://localhost:3000"
        ) as client:
            for i in range(auth_rate_limit.SIGNUP_IP_MAX):
                endpoint = "/api/v1/auth/register" if i % 2 == 0 else "/api/v1/auth/signup"
                res = await client.post(
                    endpoint,
                    json={
                        "full_name": f"User {i}",
                        "email": f"ip-user-{i}@example.com",
                        "password": "securepassword123",
                        "country": "US",
                        "contact_number": "+14155550100",
                    },
                )
                self.assertEqual(res.status_code, 201)

            blocked_ip = await client.post(
                "/api/v1/auth/register",
                json={
                    "full_name": "Blocked User",
                    "email": "ip-user-blocked@example.com",
                    "password": "securepassword123",
                    "country": "US",
                    "contact_number": "+14155550100",
                },
            )
            self.assertEqual(blocked_ip.status_code, 429)
            self.assertTrue(int(blocked_ip.headers.get("Retry-After", "0")) > 0)

        async with AsyncSessionLocal() as db:
            user_count = await db.scalar(select(func.count(User.id)))
            self.assertEqual(int(user_count or 0), auth_rate_limit.SIGNUP_IP_MAX)
