import asyncio
import base64
import json
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from fastapi import HTTPException

from app.api.auth import verify_google_credential
from app.api.v1.users import OnboardRequest, onboard
from app.core.config import settings


def encoded(value):
    return base64.urlsafe_b64encode(json.dumps(value, separators=(",", ":")).encode()).rstrip(b"=").decode()


class OnboardingSecurityTests(unittest.TestCase):
    def test_onboard_returns_existing_active_plan(self):
        from datetime import datetime, timezone

        item = SimpleNamespace(id="sub-123", user_id="user-1", service_type="call_colleague",
                               status="active", plan="starter", api_key_prefix="vc_example...",
                               created_at=datetime.now(timezone.utc))
        db = SimpleNamespace(scalar=AsyncMock(return_value=item))
        result = asyncio.run(onboard("call_colleague", OnboardRequest(plan="starter"),
                                     SimpleNamespace(id="user-1"), db))
        self.assertEqual(result["subscription"]["id"], "sub-123")

    def test_onboard_saves_pending_billing_without_issuing_key(self):
        from datetime import datetime, timezone

        item = SimpleNamespace(id="sub-1", user_id="user-1", service_type="call_colleague",
                               status="active", plan="starter", api_key_prefix="old-prefix",
                               api_key_hash="old-hash", created_at=datetime.now(timezone.utc))
        db = SimpleNamespace(scalar=AsyncMock(return_value=item), commit=AsyncMock(), refresh=AsyncMock())
        result = asyncio.run(onboard("call_colleague", OnboardRequest(plan="pro"),
                                     SimpleNamespace(id="user-1"), db))
        self.assertEqual(result["subscription"]["status"], "pending_billing")
        self.assertEqual(result["subscription"]["plan"], "pro")
        self.assertIsNone(result["api_key"])
        self.assertIsNone(item.api_key_hash)
        db.commit.assert_awaited_once()

    def test_google_id_token_requires_valid_signature_and_audience(self):
        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_numbers = private_key.public_key().public_numbers()
        def integer(value):
            return base64.urlsafe_b64encode(value.to_bytes((value.bit_length() + 7) // 8, "big")).rstrip(b"=").decode()
        jwks = {"keys": [{"kid": "test-key", "kty": "RSA", "n": integer(public_numbers.n), "e": integer(public_numbers.e)}]}

        class FakeResponse:
            def raise_for_status(self):
                pass
            def json(self):
                return jwks

        class FakeClient:
            def __init__(self, **kwargs):
                pass
            async def __aenter__(self):
                return self
            async def __aexit__(self, *args):
                pass
            async def get(self, url):
                return FakeResponse()

        def token(audience, signing_key=private_key):
            header = encoded({"alg": "RS256", "kid": "test-key"})
            claims = encoded({"iss": "https://accounts.google.com", "aud": audience,
                              "sub": "google-123", "email": "person@example.com", "email_verified": True,
                              "iat": int(time.time()), "exp": int(time.time()) + 3600})
            signed = f"{header}.{claims}".encode()
            signature = signing_key.sign(signed, padding.PKCS1v15(), hashes.SHA256())
            return f"{header}.{claims}.{base64.urlsafe_b64encode(signature).rstrip(b'=').decode()}"

        with patch("app.api.auth.httpx.AsyncClient", FakeClient), patch.object(settings, "GOOGLE_CLIENT_ID", "client-123"):
            self.assertEqual(asyncio.run(verify_google_credential(token("client-123")))["sub"], "google-123")
            with self.assertRaises(HTTPException) as wrong_audience:
                asyncio.run(verify_google_credential(token("other-client")))
            self.assertEqual(wrong_audience.exception.status_code, 401)
            with self.assertRaises(HTTPException):
                asyncio.run(verify_google_credential(token("client-123", rsa.generate_private_key(public_exponent=65537, key_size=2048))))


if __name__ == "__main__":
    unittest.main()
