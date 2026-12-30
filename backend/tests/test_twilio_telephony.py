import unittest
from unittest.mock import AsyncMock, PropertyMock, patch

from fastapi import HTTPException
from starlette.requests import Request

from app.api.v1 import voice_telephony
from app.core.config import settings
from app.services import twilio_telephony


class _FakeResponse:
    def __init__(self, status_code: int, payload: dict, text: str = ""):
        self.status_code = status_code
        self._payload = payload
        self.text = text

    def json(self) -> dict:
        return self._payload


class _FakeAsyncClient:
    def __init__(self, response: _FakeResponse, captured: list[str]):
        self._response = response
        self._captured = captured

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def get(self, url: str, **kwargs):
        self._captured.append(url)
        return self._response


class TwilioTelephonySearchTests(unittest.IsolatedAsyncioTestCase):
    async def test_us_mobile_normalizes_to_local_endpoint(self):
        captured: list[str] = []
        fake_response = _FakeResponse(
            200,
            {
                "available_phone_numbers": [
                    {
                        "phone_number": "+14155550101",
                        "friendly_name": "(415) 555-0101",
                        "locality": "San Francisco",
                        "region": "CA",
                        "capabilities": {"voice": True, "SMS": True},
                    }
                ]
            },
        )
        with (
            patch.object(settings, "TWILIO_ACCOUNT_SID", "AC_TEST_SID"),
            patch.object(settings, "TWILIO_AUTH_TOKEN", "test_token"),
            patch(
                "app.services.twilio_telephony.httpx.AsyncClient",
                return_value=_FakeAsyncClient(fake_response, captured),
            ),
        ):
            result = await twilio_telephony.search_available_numbers(
                country="US", number_type="mobile"
            )

        self.assertEqual(result["numberType"], "local")
        self.assertEqual(len(captured), 1)
        self.assertTrue(captured[0].endswith("/AvailablePhoneNumbers/US/Local.json"))
        self.assertNotIn("/US/Mobile.json", captured[0])
        self.assertEqual(len(result["numbers"]), 1)

    async def test_404_error_is_sanitized_without_account_sid(self):
        captured: list[str] = []
        raw_message = (
            "The requested resource "
            "/2010-04-01/Accounts/AC123456/AvailablePhoneNumbers/GB/Mobile.json "
            "was not found"
        )
        fake_response = _FakeResponse(404, {"message": raw_message}, text=raw_message)
        with (
            patch.object(settings, "TWILIO_ACCOUNT_SID", "AC123456"),
            patch.object(settings, "TWILIO_AUTH_TOKEN", "test_token"),
            patch(
                "app.services.twilio_telephony.httpx.AsyncClient",
                return_value=_FakeAsyncClient(fake_response, captured),
            ),
        ):
            result = await twilio_telephony.search_available_numbers(
                country="GB", number_type="mobile"
            )

        self.assertEqual(result["numbers"], [])
        self.assertNotIn("AC123456", result["error"])
        self.assertNotIn("/2010-04-01/Accounts/", result["error"])
        self.assertIn("not available for GB", result["error"])

    async def test_401_error_is_sanitized_without_provider_details(self):
        captured: list[str] = []
        raw_message = "Authenticate failed for AC123456 token hint"
        fake_response = _FakeResponse(401, {"message": raw_message}, text=raw_message)
        with (
            patch.object(settings, "TWILIO_ACCOUNT_SID", "AC123456"),
            patch.object(settings, "TWILIO_AUTH_TOKEN", "test_token"),
            patch(
                "app.services.twilio_telephony.httpx.AsyncClient",
                return_value=_FakeAsyncClient(fake_response, captured),
            ),
        ):
            result = await twilio_telephony.search_available_numbers(
                country="US", number_type="local"
            )

        self.assertEqual(result["numbers"], [])
        self.assertNotIn("AC123456", result["error"])
        self.assertNotIn("token hint", result["error"])
        self.assertEqual(
            result["error"],
            "Telephony provider authentication failed. Please contact support.",
        )

    def test_redact_provider_text_masks_sids_and_urls(self):
        ac_sid = "AC" + "0123456789abcdef" * 2
        va_sid = "VA" + "0123456789abcdef" * 2
        pn_sid = "PN" + "0123456789abcdef" * 2
        raw = (
            f"POST https://{ac_sid}:secret@api.twilio.com"
            f"/2010-04-01/Accounts/{ac_sid}/Calls.json failed; "
            f"path=/2010-04-01/Accounts/{ac_sid}/AvailablePhoneNumbers/US/Mobile.json "
            f"verify={va_sid} number={pn_sid}"
        )
        redacted = twilio_telephony._redact_provider_text(raw)
        self.assertNotIn(ac_sid, redacted)
        self.assertNotIn(va_sid, redacted)
        self.assertNotIn(pn_sid, redacted)
        self.assertNotIn("secret@", redacted)
        self.assertNotIn("api.twilio.com", redacted)
        self.assertIn("[twilio-api]", redacted)
        self.assertIn("/2010-04-01/Accounts/[redacted]", redacted)
        self.assertIn("VA***", redacted)
        self.assertIn("PN***", redacted)

    async def test_search_transport_exception_is_sanitized_in_response_and_logs(self):
        ac_sid = "AC" + "0123456789abcdef" * 2

        class _FailingClient:
            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

            async def get(self, url: str, **kwargs):
                raise RuntimeError(
                    f"ConnectError for https://api.twilio.com/2010-04-01/Accounts/{ac_sid}/AvailablePhoneNumbers/US/Local.json"
                )

        with (
            patch.object(settings, "TWILIO_ACCOUNT_SID", ac_sid),
            patch.object(settings, "TWILIO_AUTH_TOKEN", "test_token"),
            patch(
                "app.services.twilio_telephony.httpx.AsyncClient",
                return_value=_FailingClient(),
            ),
            self.assertLogs("call_colleague.twilio", level="WARNING") as captured_logs,
        ):
            result = await twilio_telephony.search_available_numbers(
                country="US", number_type="local"
            )

        self.assertEqual(result["numbers"], [])
        self.assertEqual(
            result["error"],
            "Unable to reach the phone number provider right now. Please try again.",
        )
        self.assertNotIn(ac_sid, result["error"])
        self.assertNotIn("api.twilio.com", result["error"])
        joined_logs = "\n".join(captured_logs.output)
        self.assertNotIn(ac_sid, joined_logs)
        self.assertNotIn("api.twilio.com", joined_logs)
        self.assertIn("[twilio-api]", joined_logs)

    async def test_telephony_otp_send_and_verify_sanitize_provider_errors(self):
        ac_sid = "AC" + "0123456789abcdef" * 2
        va_sid = "VA" + "0123456789abcdef" * 2
        raw_error = (
            f"Twilio Verify failed at https://verify.twilio.com/v2/Services/{va_sid}/Verifications "
            f"for account {ac_sid}"
        )

        def _make_request() -> Request:
            return Request(
                {
                    "type": "http",
                    "method": "POST",
                    "path": "/api/v1/telephony/otp",
                    "headers": [],
                    "client": ("127.0.0.1", 12345),
                }
            )

        with (
            patch.object(settings, "TWILIO_ACCOUNT_SID", ac_sid),
            patch.object(settings, "TWILIO_AUTH_TOKEN", "test_token"),
            patch.object(settings, "TWILIO_VERIFY_SERVICE_SID", va_sid),
            patch.object(voice_telephony, "require_phone"),
            patch.object(
                type(voice_telephony.settings),
                "cc_live",
                new_callable=PropertyMock,
                return_value=False,
            ),
            patch.object(
                voice_telephony.twilio_telephony,
                "send_twilio_verify_otp",
                new=AsyncMock(side_effect=RuntimeError(raw_error)),
            ),
            patch.object(
                voice_telephony.twilio_telephony,
                "check_twilio_verify_otp",
                new=AsyncMock(side_effect=RuntimeError(raw_error)),
            ),
            patch.object(voice_telephony, "_otp_ip_hits", {}),
            patch.object(voice_telephony, "_otp_send_hits", {}),
            self.assertLogs("call_colleague.telephony", level="WARNING") as captured_logs,
        ):
            with self.assertRaises(HTTPException) as send_ctx:
                await voice_telephony.telephony_otp(
                    _make_request(),
                    voice_telephony.OtpRequest(
                        action="send",
                        phoneNumber="+14155550100",
                        channel="sms",
                    ),
                    db=None,
                    user=None,
                )
            with self.assertRaises(HTTPException) as verify_ctx:
                await voice_telephony.telephony_otp(
                    _make_request(),
                    voice_telephony.OtpRequest(
                        action="verify",
                        phoneNumber="+14155550100",
                        code="123456",
                    ),
                    db=None,
                    user=None,
                )

        self.assertEqual(send_ctx.exception.status_code, 502)
        self.assertEqual(verify_ctx.exception.status_code, 502)
        for detail in (send_ctx.exception.detail, verify_ctx.exception.detail):
            self.assertNotIn(ac_sid, detail)
            self.assertNotIn(va_sid, detail)
            self.assertNotIn("verify.twilio.com", detail)
        joined_logs = "\n".join(captured_logs.output)
        self.assertNotIn(ac_sid, joined_logs)
        self.assertNotIn(va_sid, joined_logs)
        self.assertNotIn("verify.twilio.com", joined_logs)
        self.assertIn("[twilio-api]", joined_logs)
