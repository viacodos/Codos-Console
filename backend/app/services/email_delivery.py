"""Reusable asynchronous SMTP email delivery service for Usage & Analytics alerts."""

import asyncio
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr
import html
import smtplib
from typing import Callable, Optional
from urllib.parse import urlsplit

from app.core.config import settings


def _public_base_url() -> Optional[str]:
    """Return trusted public frontend URL for email links, or None if invalid/missing."""
    candidate = (settings.FRONTEND_URL or "").strip().rstrip("/")
    if not candidate:
        candidate = (settings.APP_PUBLIC_URL or "").strip().rstrip("/")
    if not candidate:
        return None
    parsed = urlsplit(candidate)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return None
    return candidate


def email_delivery_unavailable_reason(*, require_alerts_enabled=True) -> Optional[str]:
    if require_alerts_enabled and not settings.USAGE_EMAIL_ALERTS_ENABLED:
        return "Email alerts are disabled in this environment (USAGE_EMAIL_ALERTS_ENABLED=false)."
    missing = []
    if not (settings.SMTP_HOST or "").strip():
        missing.append("SMTP_HOST")
    if not settings.SMTP_PORT or settings.SMTP_PORT <= 0:
        missing.append("SMTP_PORT")
    if not (settings.SMTP_FROM_EMAIL or "").strip():
        missing.append("SMTP_FROM_EMAIL")
    if not _public_base_url():
        missing.append("FRONTEND_URL/APP_PUBLIC_URL")
    if missing:
        return f"SMTP email delivery is incomplete (missing {', '.join(missing)})."
    return None


def is_email_delivery_configured() -> bool:
    return email_delivery_unavailable_reason() is None


def get_public_dashboard_urls() -> tuple[str, str]:
    base = _public_base_url() or "http://localhost:3000"
    dashboard_url = f"{base}/console#analytics"
    settings_url = f"{base}/console#analytics"
    return dashboard_url, settings_url


@dataclass(frozen=True)
class EmailPayload:
    to_email: str
    subject: str
    text_body: str
    html_body: str
    message_id: str


@dataclass(frozen=True)
class SendResult:
    ok: bool
    transient: bool = False
    reason: Optional[str] = None


def _build_message(payload: EmailPayload) -> EmailMessage:
    msg = EmailMessage()
    from_email = (settings.SMTP_FROM_EMAIL or "noreply@localhost").strip()
    from_name = (settings.SMTP_FROM_NAME or "Codos Console").strip()
    msg["From"] = formataddr((from_name, from_email))
    msg["To"] = payload.to_email.strip()
    msg["Subject"] = payload.subject
    msg["Message-ID"] = payload.message_id
    msg.set_content(payload.text_body)
    msg.add_alternative(payload.html_body, subtype="html")
    return msg


def _classify_smtp_error(exc: Exception) -> SendResult:
    if isinstance(exc, (smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused, smtplib.SMTPAuthenticationError)):
        return SendResult(ok=False, transient=False, reason=type(exc).__name__)
    if isinstance(exc, smtplib.SMTPResponseException):
        code = int(getattr(exc, "smtp_code", 0) or 0)
        is_transient = 400 <= code < 500
        return SendResult(ok=False, transient=is_transient, reason=f"SMTP_{code}")
    if isinstance(
        exc,
        (
            OSError,
            TimeoutError,
            smtplib.SMTPConnectError,
            smtplib.SMTPServerDisconnected,
            smtplib.SMTPHeloError,
        ),
    ):
        return SendResult(ok=False, transient=True, reason=type(exc).__name__)
    return SendResult(ok=False, transient=False, reason=type(exc).__name__)


def _send_sync(payload: EmailPayload, smtp_factory: Optional[Callable[..., smtplib.SMTP]] = None) -> SendResult:
    msg = _build_message(payload)
    host = (settings.SMTP_HOST or "").strip()
    port = int(settings.SMTP_PORT or 587)
    factory = smtp_factory or smtplib.SMTP
    try:
        with factory(host, port, timeout=15) as server:
            if settings.SMTP_STARTTLS and hasattr(server, "starttls"):
                server.starttls()
            username = (settings.SMTP_USERNAME or "").strip()
            password = settings.SMTP_PASSWORD or ""
            if username and password and hasattr(server, "login"):
                server.login(username, password)
            server.send_message(msg)
        return SendResult(ok=True)
    except Exception as exc:
        return _classify_smtp_error(exc)


async def send_smtp_email(
    payload: EmailPayload,
    smtp_factory: Optional[Callable[..., smtplib.SMTP]] = None,
    *, require_alerts_enabled=True,
) -> SendResult:
    reason = email_delivery_unavailable_reason(require_alerts_enabled=require_alerts_enabled)
    if reason is not None and smtp_factory is None:
        return SendResult(ok=False, transient=True, reason="smtp_not_configured")
    return await asyncio.to_thread(_send_sync, payload, smtp_factory)


SERVICE_EMAIL_LABELS = {
    "voice": ("Call Colleague", "minutes"),
    "skybeak": ("SkyBeak AI", "tokens"),
    "marketplace": ("API Marketplace", "prepaid credits"),
}


def build_low_balance_email(
    to_email: str,
    service: str,
    severity: str,
    remaining_display: str,
    threshold_display: str,
    message_id: str,
) -> EmailPayload:
    service_name, unit_label = SERVICE_EMAIL_LABELS.get(service, ("Codos service", "credits"))
    dashboard_url, settings_url = get_public_dashboard_urls()

    if severity == "exhausted":
        subject = f"Your {service_name} {unit_label} are exhausted"
        headline = f"{service_name} balance exhausted"
        summary = f"Your {service_name} balance has reached {remaining_display}."
    elif severity == "critical":
        subject = f"Your {service_name} {unit_label} are critically low"
        headline = f"{service_name} balance critically low"
        summary = (
            f"Your {service_name} balance is {remaining_display}, at or below your critical threshold "
            f"of {threshold_display}."
        )
    else:
        subject = f"Your {service_name} {unit_label} are running low"
        headline = f"{service_name} balance running low"
        summary = (
            f"Your {service_name} balance is {remaining_display}, at or below your warning threshold "
            f"of {threshold_display}."
        )

    text_body = (
        f"{headline}\n\n"
        f"{summary}\n\n"
        f"View Usage & Analytics: {dashboard_url}\n"
        f"Manage notification settings: {settings_url}\n\n"
        "You received this message because low-balance email alerts are enabled for your Codos Console account."
    )

    safe_headline = html.escape(headline)
    safe_summary = html.escape(summary)
    safe_dashboard = html.escape(dashboard_url, quote=True)
    safe_settings = html.escape(settings_url, quote=True)
    html_body = f"""<!doctype html>
<html lang="en">
  <body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
      <h2 style="margin:0 0 12px;color:#14213d;font-size:20px;">{safe_headline}</h2>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.5;">{safe_summary}</p>
      <p style="margin:0 0 12px;">
        <a href="{safe_dashboard}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px;font-weight:600;">
          Open Usage &amp; Analytics
        </a>
      </p>
      <p style="margin:16px 0 0;font-size:12px;color:#475569;">
        <a href="{safe_settings}" style="color:#0f766e;">Manage notification settings</a>
      </p>
    </div>
  </body>
</html>"""

    return EmailPayload(
        to_email=to_email,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
        message_id=message_id,
    )


def build_verification_email(to_email: str, token: str, expires_minutes: int, message_id: str) -> EmailPayload:
    dashboard_url, _ = get_public_dashboard_urls()
    subject = "Verify your email for Codos Console usage alerts"
    text_body = (
        "Confirm your email address to enable low-balance email notifications in Codos Console.\n\n"
        f"Verification code: {token}\n"
        f"This code expires in {expires_minutes} minutes.\n\n"
        f"Enter it in Notification Settings: {dashboard_url}\n"
    )
    safe_token = html.escape(token)
    safe_url = html.escape(dashboard_url, quote=True)
    html_body = f"""<!doctype html>
<html lang="en">
  <body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
      <h2 style="margin:0 0 12px;color:#14213d;font-size:20px;">Verify your email address</h2>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.5;">
        Enter the verification code below in Usage &amp; Analytics &rarr; Manage notifications to enable email alerts.
      </p>
      <div style="font-family:ui-monospace,Consolas,monospace;font-size:16px;font-weight:700;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;padding:12px 16px;letter-spacing:0.04em;margin-bottom:14px;">
        {safe_token}
      </div>
      <p style="margin:0 0 16px;font-size:12px;color:#475569;">Expires in {expires_minutes} minutes.</p>
      <a href="{safe_url}" style="color:#0f766e;font-size:13px;font-weight:600;">Return to Usage &amp; Analytics</a>
    </div>
  </body>
</html>"""
    return EmailPayload(
        to_email=to_email,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
        message_id=message_id,
    )
