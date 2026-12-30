"""Unit tests for HttpOnly customer session cookies and CSRF checks."""
from datetime import datetime, timezone
import time
import unittest
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException
from starlette.requests import Request

from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    CUSTOMER_SESSION_COOKIE,
    CUSTOMER_SESSION_MAX_AGE,
    _encode_json,
    create_access_token,
    hash_password,
    require_admin,
    require_admin_reader,
)
from app.main import app
from app.models.user import User


class _FakeScalarsResult:
    def __init__(self, items):
        self._items = items

    def all(self):
        return list(self._items)


class _FakeSession:
    def __init__(self, users_by_email: dict[str, User] | None = None):
        self.users_by_id: dict[str, User] = {}
        self.users_by_email: dict[str, User] = {}
        for user in (users_by_email or {}).values():
            self.users_by_id[user.id] = user
            self.users_by_email[user.email] = user

    def add(self, obj):
        if isinstance(obj, User):
            if not obj.id:
                obj.id = f"user-{len(self.users_by_id) + 1}"
            if not obj.created_at:
                obj.created_at = datetime.now(timezone.utc)
            if not obj.role:
                obj.role = "user"
            if not obj.account_status:
                obj.account_status = "active"
            if not obj.auth_provider:
                obj.auth_provider = "email"
            self.users_by_id[obj.id] = obj
            self.users_by_email[obj.email] = obj

    async def commit(self):
        return None

    async def refresh(self, obj):
        return None

    async def get(self, model, ident):
        if model is User:
            return self.users_by_id.get(ident)
        return None

    async def scalar(self, statement):
        sql = " ".join(str(statement).split())
        params = statement.compile().params
        email = next((v for k, v in params.items() if "email" in k), None)
        if sql.startswith("SELECT users.id FROM users") and email is not None:
            user = self.users_by_email.get(email)
            return user.id if user else None
        if "FROM users" in sql and email is not None:
            return self.users_by_email.get(email)
        return None

    async def scalars(self, statement):
        return _FakeScalarsResult([])


def _make_expired_jwt(user_id: str) -> str:
    header = _encode_json({"alg": "HS256", "typ": "JWT"})
    payload = _encode_json({"sub": user_id, "exp": int(time.time()) - 60})
    return f"{header}.{payload}.invalid"


class CookieAuthTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.db = _FakeSession()
        self._rate_limit_patcher = patch(
            "app.services.auth_rate_limit.consume", new=AsyncMock(return_value=10)
        )
        self._rate_limit_patcher.start()

        async def _override_db():
            yield self.db

        app.dependency_overrides[get_db] = _override_db

    async def asyncTearDown(self):
        app.dependency_overrides.pop(get_db, None)
        self._rate_limit_patcher.stop()

    def _assert_cookie_attributes(self, set_cookie_header: str):
        lower = set_cookie_header.lower()
        self.assertIn(f"{CUSTOMER_SESSION_COOKIE}=", set_cookie_header)
        self.assertIn("httponly", lower)
        self.assertIn("samesite=lax", lower)
        self.assertIn(f"path={settings.API_V1_STR.lower()}", lower)
        self.assertIn(f"max-age={CUSTOMER_SESSION_MAX_AGE}", lower)

    async def test_register_and_login_set_httponly_cookie_and_dashboard_works(self):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://localhost:3000"
        ) as client:
            reg_res = await client.post(
                "/api/v1/auth/register",
                json={
                    "full_name": "Cookie User",
                    "email": "cookie@example.com",
                    "password": "securepassword123",
                    "country": "US",
                    "contact_number": "+14155550100",
                },
            )
            self.assertEqual(reg_res.status_code, 201)
            reg_data = reg_res.json()
            self.assertIsInstance(reg_data.get("session_expires_at"), int)
            self.assertTrue(reg_data.get("access_token"))
            self._assert_cookie_attributes(reg_res.headers.get("set-cookie", ""))

            # Dashboard works with ONLY the HttpOnly cookie.
            dash_cookie = await client.get("/api/v1/users/me/dashboard")
            self.assertEqual(dash_cookie.status_code, 200)
            self.assertEqual(dash_cookie.json()["profile"]["email"], "cookie@example.com")
            self.assertEqual(
                dash_cookie.json()["session_expires_at"], reg_data["session_expires_at"]
            )

            # Logout clears cookie and blocks subsequent cookie-only dashboard requests.
            logout_res = await client.post("/api/v1/auth/logout")
            self.assertEqual(logout_res.status_code, 200)
            self.assertEqual(logout_res.json(), {"ok": True})
            logout_cookie = logout_res.headers.get("set-cookie", "").lower()
            self.assertIn(f"{CUSTOMER_SESSION_COOKIE}=", logout_cookie)
            self.assertIn("max-age=0", logout_cookie)

            dash_after_logout = await client.get("/api/v1/users/me/dashboard")
            self.assertEqual(dash_after_logout.status_code, 401)

            # Login re-issues the HttpOnly cookie.
            login_res = await client.post(
                "/api/v1/auth/login",
                json={"email": "cookie@example.com", "password": "securepassword123"},
            )
            self.assertEqual(login_res.status_code, 200)
            login_data = login_res.json()
            self.assertIsInstance(login_data.get("session_expires_at"), int)
            self._assert_cookie_attributes(login_res.headers.get("set-cookie", ""))

            # Dashboard still accepts explicit Authorization: Bearer token.
            bearer = create_access_token(login_data["user"]["id"])
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app), base_url="http://localhost:3000"
            ) as bearer_client:
                dash_bearer = await bearer_client.get(
                    "/api/v1/users/me/dashboard",
                    headers={"Authorization": f"Bearer {bearer}"},
                )
            self.assertEqual(dash_bearer.status_code, 200)
            self.assertEqual(dash_bearer.json()["profile"]["email"], "cookie@example.com")

    async def test_cookie_csrf_blocks_cross_site_and_bad_origin_mutations(self):
        user = User(
            id="csrf-user-1",
            full_name="CSRF User",
            email="csrf@example.com",
            password_hash=hash_password("securepassword123"),
            country="US",
            contact_number="",
            auth_provider="email",
            role="user",
            account_status="active",
            created_at=datetime.now(timezone.utc),
        )
        self.db.add(user)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://localhost:3000"
        ) as client:
            login_res = await client.post(
                "/api/v1/auth/login",
                json={"email": "csrf@example.com", "password": "securepassword123"},
            )
            self.assertEqual(login_res.status_code, 200)

            cross_site = await client.post(
                "/api/v1/users/me/api-key",
                headers={"Sec-Fetch-Site": "cross-site"},
            )
            self.assertEqual(cross_site.status_code, 403)

            bad_origin = await client.post(
                "/api/v1/users/me/api-key",
                headers={"Origin": "https://evil.example.com"},
            )
            self.assertEqual(bad_origin.status_code, 403)

            same_origin = await client.post(
                "/api/v1/users/me/api-key",
                headers={"Origin": "http://localhost:3000", "Sec-Fetch-Site": "same-origin"},
            )
            self.assertEqual(same_origin.status_code, 200)
            self.assertTrue(same_origin.json()["api_key"].startswith("vc_master_"))

    async def test_auth_session_endpoint_guest_active_and_expired_cookie(self):
        user = User(
            id="sess-user-1",
            full_name="Session User",
            email="session@example.com",
            password_hash=hash_password("securepassword123"),
            country="US",
            contact_number="",
            auth_provider="email",
            role="user",
            account_status="active",
            created_at=datetime.now(timezone.utc),
        )
        self.db.add(user)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://localhost:3000"
        ) as client:
            guest = await client.get("/api/v1/auth/session")
            self.assertEqual(guest.status_code, 200)
            self.assertEqual(
                guest.json(),
                {
                    "authenticated": False,
                    "expired": False,
                    "session_expires_at": None,
                    "dashboard": None,
                },
            )

            login_res = await client.post(
                "/api/v1/auth/login",
                json={"email": "session@example.com", "password": "securepassword123"},
            )
            self.assertEqual(login_res.status_code, 200)

            active = await client.get("/api/v1/auth/session")
            self.assertEqual(active.status_code, 200)
            active_data = active.json()
            self.assertTrue(active_data["authenticated"])
            self.assertFalse(active_data["expired"])
            self.assertIsInstance(active_data["session_expires_at"], int)
            self.assertEqual(active_data["dashboard"]["profile"]["email"], "session@example.com")

            client.cookies.set(
                CUSTOMER_SESSION_COOKIE,
                _make_expired_jwt(user.id),
                path=settings.API_V1_STR,
            )
            expired = await client.get("/api/v1/auth/session")
            self.assertEqual(expired.status_code, 200)
            self.assertEqual(
                expired.json(),
                {
                    "authenticated": False,
                    "expired": True,
                    "session_expires_at": None,
                    "dashboard": None,
                },
            )
            clear_header = expired.headers.get("set-cookie", "").lower()
            self.assertIn(f"{CUSTOMER_SESSION_COOKIE}=", clear_header)
            self.assertIn("max-age=0", clear_header)

    async def test_optional_user_ignores_expired_cookie(self):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://localhost:3000"
        ) as client:
            client.cookies.set(
                CUSTOMER_SESSION_COOKIE,
                _make_expired_jwt("ghost-user"),
                path=settings.API_V1_STR,
            )
            res = await client.get("/api/v1/usage/current")
            self.assertEqual(res.status_code, 200)
            self.assertIsNone(res.json()["user_id"])

    async def test_admin_dependencies_reject_customer_session_cookie(self):
        admin_token = create_access_token("admin-user-1")
        request = Request(
            {
                "type": "http",
                "method": "GET",
                "path": "/api/v1/admin/call-colleague/usage/summary",
                "headers": [
                    (b"cookie", f"{CUSTOMER_SESSION_COOKIE}={admin_token}".encode())
                ],
            }
        )
        for dependency in (require_admin, require_admin_reader):
            with self.assertRaises(HTTPException) as ctx:
                await dependency(request, credentials=None, db=self.db)
            self.assertEqual(ctx.exception.status_code, 401)
