"""Authenticated customer routes for Usage & Analytics, notification preferences, alerts, and email verification."""

from datetime import date, datetime, timedelta, timezone
import hashlib
import secrets
from typing import Literal, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.usage_notifications import UserEmailVerification
from app.models.user import User, is_email_verified
from app.schemas.analytics import (
    AlertsResponse,
    AnalyticsSnapshotResponse,
    EmailVerificationConfirmRequest,
    EmailVerificationStatusResponse,
    PreferencesResponse,
    UpdatePreferencesRequest,
)
from app.services.analytics.date_ranges import parse_date_window
from app.services.analytics.overview import build_analytics_snapshot
from app.services.email_delivery import (
    build_verification_email,
    email_delivery_unavailable_reason,
    is_email_delivery_configured,
    send_smtp_email,
)
from app.services.service_balances import read_service_balances
from app.services.usage_alerts import (
    evaluate_account_alerts,
    get_user_preferences_list,
    save_user_preferences,
)

router = APIRouter(tags=["Usage & Analytics"])

VERIFICATION_EXPIRY_MINUTES = 30


def _set_private_headers(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["Pragma"] = "no-cache"


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


@router.get("/users/me/analytics", response_model=AnalyticsSnapshotResponse)
async def get_my_analytics(
    response: Response,
    start: date = Query(..., description="Inclusive local start date (YYYY-MM-DD)"),
    end: date = Query(..., description="Inclusive local end date (YYYY-MM-DD)"),
    timezone_param: str = Query(..., alias="timezone", min_length=1, max_length=100),
    service: Literal["overview", "voice", "skybeak", "marketplace"] = Query(default="overview"),
    agent_id: Optional[str] = Query(default=None, max_length=64),
    model_id: Optional[str] = Query(default=None, max_length=64),
    product_id: Optional[str] = Query(default=None, max_length=64),
    channel: Optional[Literal["all", "web_chat", "external_api"]] = Query(default=None),
    user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    _set_private_headers(response)

    # Validate filter compatibility with requested service tab.
    if agent_id is not None and service != "voice":
        raise HTTPException(status_code=422, detail="agent_id filter is only valid for the voice service.")
    if (model_id is not None or channel is not None) and service != "skybeak":
        raise HTTPException(status_code=422, detail="model_id and channel filters are only valid for the skybeak service.")
    if product_id is not None and service != "marketplace":
        raise HTTPException(status_code=422, detail="product_id filter is only valid for the marketplace service.")

    window = parse_date_window(start, end, timezone_param)
    # Strictly scope to authenticated user.id even if the user holds the admin role.
    snapshot = await build_analytics_snapshot(
        db=db,
        user_id=user.id,
        window=window,
        service=service,
        agent_id=agent_id,
        model_id=model_id,
        product_id=product_id,
        channel=channel,
    )
    return snapshot


@router.get("/users/me/analytics/preferences", response_model=PreferencesResponse)
async def get_my_analytics_preferences(
    response: Response,
    user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    _set_private_headers(response)
    prefs = await get_user_preferences_list(db, user.id)
    reason = email_delivery_unavailable_reason()
    return {
        "preferences": prefs,
        "email": user.email,
        "emailVerified": is_email_verified(user),
        "emailDeliveryConfigured": reason is None,
        "emailDeliveryUnavailableReason": reason,
    }


@router.put("/users/me/analytics/preferences", response_model=PreferencesResponse)
async def update_my_analytics_preferences(
    body: UpdatePreferencesRequest,
    response: Response,
    user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    _set_private_headers(response)
    saved = await save_user_preferences(
        db, user.id, [item.model_dump() for item in body.preferences]
    )
    reason = email_delivery_unavailable_reason()
    return {
        "preferences": saved,
        "email": user.email,
        "emailVerified": is_email_verified(user),
        "emailDeliveryConfigured": reason is None,
        "emailDeliveryUnavailableReason": reason,
    }


@router.get("/users/me/analytics/alerts", response_model=AlertsResponse)
async def get_my_analytics_alerts(
    response: Response,
    user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    _set_private_headers(response)
    balances = await read_service_balances(db, user.id)
    alerts = await evaluate_account_alerts(db, user.id, balances=balances)
    return {
        "alerts": alerts,
        "balancesSnapshotAt": balances.snapshot_at,
        "emailDeliveryConfigured": is_email_delivery_configured(),
    }


@router.post("/users/me/email-verification/request", response_model=EmailVerificationStatusResponse)
async def request_email_verification(
    response: Response,
    user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    _set_private_headers(response)
    if is_email_verified(user):
        return {
            "email": user.email,
            "emailVerified": True,
            "message": "Your email address is already verified.",
            "expiresAt": None,
        }
    reason = email_delivery_unavailable_reason()
    if reason is not None:
        raise HTTPException(status_code=503, detail=reason)

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=VERIFICATION_EXPIRY_MINUTES)
    raw_token = secrets.token_urlsafe(24)
    token_hash = _hash_token(raw_token)

    # Invalidate any previously issued unused verification tokens for this user.
    await db.execute(
        update(UserEmailVerification)
        .where(
            UserEmailVerification.user_id == user.id,
            UserEmailVerification.used_at.is_(None),
        )
        .values(used_at=now)
    )
    record = UserEmailVerification(
        id=str(uuid.uuid4()),
        user_id=user.id,
        email=user.email.strip().lower(),
        token_hash=token_hash,
        expires_at=expires_at,
        created_at=now,
    )
    db.add(record)
    await db.commit()

    payload = build_verification_email(
        to_email=user.email,
        token=raw_token,
        expires_minutes=VERIFICATION_EXPIRY_MINUTES,
        message_id=f"<verify-{record.id}@codos-console.local>",
    )
    result = await send_smtp_email(payload)
    if not result.ok:
        raise HTTPException(
            status_code=503,
            detail="Could not send verification email right now. Please try again later.",
        )

    return {
        "email": user.email,
        "emailVerified": False,
        "message": "Verification code sent to your account email.",
        "expiresAt": expires_at.isoformat().replace("+00:00", "Z"),
    }


@router.post("/users/me/email-verification/confirm", response_model=EmailVerificationStatusResponse)
async def confirm_email_verification(
    body: EmailVerificationConfirmRequest,
    response: Response,
    user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    _set_private_headers(response)
    from sqlalchemy import select

    now = datetime.now(timezone.utc)
    token_hash = _hash_token(body.token.strip())
    record = await db.scalar(
        select(UserEmailVerification)
        .where(
            UserEmailVerification.user_id == user.id,
            UserEmailVerification.token_hash == token_hash,
        )
        .with_for_update()
    )
    if record is None:
        raise HTTPException(status_code=400, detail="Invalid verification code.")
    if record.used_at is not None:
        raise HTTPException(status_code=400, detail="This verification code has already been used.")
    if record.expires_at <= now:
        raise HTTPException(status_code=400, detail="This verification code has expired.")
    if record.email.strip().lower() != user.email.strip().lower():
        raise HTTPException(status_code=400, detail="Your account email has changed. Request a new code.")

    record.used_at = now
    user.email_verified_at = now
    user.verified_email = user.email.strip().lower()
    await db.commit()

    return {
        "email": user.email,
        "emailVerified": True,
        "message": "Your email address has been verified for low-balance alerts.",
        "expiresAt": None,
    }
