"""Atomic PostgreSQL rate limiting for customer authentication endpoints."""
import os

from fastapi import HTTPException, Request

from app.services.voice_limits import consume

LOGIN_WINDOW_SECONDS = 600
LOGIN_IP_MAX = 20
LOGIN_EMAIL_MAX = 8

SIGNUP_WINDOW_SECONDS = 3600
SIGNUP_IP_MAX = 5
SIGNUP_EMAIL_MAX = 3


def get_auth_client_ip(request: Request) -> str:
    if os.getenv("VERCEL"):
        for header in ("x-vercel-forwarded-for", "x-forwarded-for"):
            raw = request.headers.get(header, "")
            first = raw.split(",")[0].strip()
            if first:
                return first[:64]
    return (request.client.host if request.client else "unknown")[:64]


async def _consume_or_429(
    scope: str, subject: str, maximum: int, seconds: int, detail: str
) -> None:
    try:
        await consume(scope, subject, maximum, seconds)
    except HTTPException as exc:
        if exc.status_code == 429:
            raise HTTPException(
                status_code=429, detail=detail, headers=exc.headers
            ) from exc
        raise


async def enforce_login_rate_limit(request: Request, email: str) -> None:
    detail = "Too many sign-in attempts. Please wait a few minutes and try again."
    client_ip = get_auth_client_ip(request)
    normalized_email = (email or "").strip().lower()[:320]
    await _consume_or_429(
        "auth-login-ip", client_ip, LOGIN_IP_MAX, LOGIN_WINDOW_SECONDS, detail
    )
    if normalized_email:
        await _consume_or_429(
            "auth-login-email",
            normalized_email,
            LOGIN_EMAIL_MAX,
            LOGIN_WINDOW_SECONDS,
            detail,
        )


async def enforce_signup_rate_limit(request: Request, email: str) -> None:
    detail = "Too many account creation attempts. Please wait before trying again."
    client_ip = get_auth_client_ip(request)
    normalized_email = (email or "").strip().lower()[:320]
    await _consume_or_429(
        "auth-signup-ip", client_ip, SIGNUP_IP_MAX, SIGNUP_WINDOW_SECONDS, detail
    )
    if normalized_email:
        await _consume_or_429(
            "auth-signup-email",
            normalized_email,
            SIGNUP_EMAIL_MAX,
            SIGNUP_WINDOW_SECONDS,
            detail,
        )
