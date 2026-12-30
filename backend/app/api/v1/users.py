import hashlib
import secrets
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import (
    CUSTOMER_SESSION_COOKIE,
    _bearer,
    _decode_token_claims,
    clear_session_cookie,
    create_access_token_with_expiry,
    get_current_active_user,
    hash_password,
    set_session_cookie,
    verify_password,
)
from app.models.user import CallColleagueOnboardingDraft, ServiceBalance, User, UserServiceSubscription, is_email_verified
from app.services.auth_rate_limit import (
    enforce_login_rate_limit,
    enforce_signup_rate_limit,
)
from app.services.service_balances import read_service_balances

router = APIRouter(tags=["users"])


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=1, max_length=180)
    email: str = Field(pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$", max_length=320)
    password: str = Field(min_length=10, max_length=128)
    country: str = Field(default="", max_length=120)
    contact_number: str = Field(default="", max_length=40)


class LoginRequest(BaseModel):
    email: str
    password: str


class OnboardRequest(BaseModel):
    plan: str = Field(min_length=1, max_length=80)


class CallColleagueDraftRequest(BaseModel):
    configuration: dict


def user_profile(user: User) -> dict:
    return {"id": user.id, "full_name": user.full_name, "email": user.email,
            "email_verified": is_email_verified(user),
            "country": user.country, "contact_number": user.contact_number,
            "auth_provider": user.auth_provider, "role": user.role,
            "account_status": user.account_status, "created_at": user.created_at.isoformat()}


def service_payload(item: UserServiceSubscription) -> dict:
    return {"id": item.id, "service_type": item.service_type, "status": item.status, "plan": item.plan,
            "plan_name": item.plan,
            "api_key_prefix": item.api_key_prefix, "created_at": item.created_at.isoformat()}


async def _build_dashboard_payload(
    db: AsyncSession,
    user: User,
    session_expires_at: int | None = None,
) -> dict:
    subscriptions = (await db.scalars(select(UserServiceSubscription).where(UserServiceSubscription.user_id == user.id))).all()
    return {
        "profile": user_profile(user),
        "role": user.role,
        "services": {item.service_type: service_payload(item) for item in subscriptions},
        "onboarded_services": [item.service_type for item in subscriptions if item.status == "active"],
        "master_api_key_prefix": user.master_api_key_prefix,
        "session_expires_at": session_expires_at,
        "features": [{"service_type": "call_colleague", "name": "Call Colleague", "href": "/console?tab=voice"},
                     {"service_type": "skybeak", "name": "SkyBeak AI Models", "href": "/models"}],
    }


@router.post("/auth/register", status_code=201)
async def register(body: RegisterRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    email = body.email.strip().lower()
    await enforce_signup_rate_limit(request, email)
    if not body.full_name.strip():
        raise HTTPException(status_code=422, detail="Full name is required")
    if await db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(status_code=409, detail="Email already registered")
    user = User(full_name=body.full_name.strip(), email=email, password_hash=hash_password(body.password),
                country=body.country.strip(), contact_number=body.contact_number.strip())
    db.add(user)
    await db.commit()
    await db.refresh(user)
    token, exp = create_access_token_with_expiry(user.id)
    set_session_cookie(response, request, token)
    return {"access_token": token, "token_type": "bearer", "session_expires_at": exp, "user": user_profile(user)}


@router.post("/auth/login")
async def login(body: LoginRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    email = body.email.strip().lower()
    await enforce_login_rate_limit(request, email)
    user = await db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if user.account_status != "active":
        raise HTTPException(status_code=403, detail="Account suspended")
    token, exp = create_access_token_with_expiry(user.id)
    set_session_cookie(response, request, token)
    return {"access_token": token, "token_type": "bearer", "session_expires_at": exp, "user": user_profile(user)}


@router.post("/auth/logout")
async def logout(request: Request, response: Response):
    clear_session_cookie(response, request)
    return {"ok": True}


@router.get("/auth/session")
async def auth_session(
    request: Request,
    response: Response,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store"
    from_cookie = False
    raw_token: str | None = None
    if credentials is not None and credentials.scheme.lower() == "bearer":
        raw_token = credentials.credentials
    else:
        cookie_token = request.cookies.get(CUSTOMER_SESSION_COOKIE)
        if cookie_token:
            raw_token = cookie_token
            from_cookie = True

    if not raw_token:
        return {"authenticated": False, "expired": False, "session_expires_at": None, "dashboard": None}

    try:
        user_id, exp = _decode_token_claims(raw_token)
    except HTTPException:
        if from_cookie:
            clear_session_cookie(response, request)
        return {"authenticated": False, "expired": True, "session_expires_at": None, "dashboard": None}

    user = await db.get(User, user_id)
    if user is None:
        if from_cookie:
            clear_session_cookie(response, request)
        return {"authenticated": False, "expired": True, "session_expires_at": None, "dashboard": None}

    if user.account_status != "active":
        if from_cookie:
            clear_session_cookie(response, request)
        return {"authenticated": False, "expired": False, "session_expires_at": None, "dashboard": None}

    dashboard = await _build_dashboard_payload(db, user, exp)
    return {"authenticated": True, "expired": False, "session_expires_at": exp, "dashboard": dashboard}


@router.get("/users/me/balances")
async def my_balances(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    snapshot = await read_service_balances(db, user.id)
    return snapshot.as_simple_dict()


@router.get("/users/me/dashboard")
async def my_dashboard(request: Request, user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    return await _build_dashboard_payload(db, user, getattr(request.state, "session_expires_at", None))


@router.post("/users/me/onboard/{service_type}")
async def onboard(service_type: Literal["skybeak", "call_colleague"], body: OnboardRequest,
                  user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    plan = body.plan.strip().lower()
    if plan not in {"starter", "pro", "enterprise"}:
        raise HTTPException(status_code=422, detail="Choose starter, pro, or enterprise")
    item = await db.scalar(select(UserServiceSubscription).where(
        UserServiceSubscription.user_id == user.id, UserServiceSubscription.service_type == service_type))
    if item is not None and item.status == "active" and item.plan == plan:
        return {"subscription": service_payload(item), "api_key": None}
    if item is None:
        item = UserServiceSubscription(user_id=user.id, service_type=service_type, plan=plan)
        db.add(item)
    else:
        item.plan = plan
    item.status = "pending_billing"
    item.api_key_prefix = None
    item.api_key_hash = None
    await db.commit()
    await db.refresh(item)
    return {"subscription": service_payload(item), "api_key": None}


@router.post("/users/me/service-key/{service_type}")
async def rotate_service_api_key(service_type: Literal["skybeak", "call_colleague"],
                                 user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    item = await db.scalar(select(UserServiceSubscription).where(
        UserServiceSubscription.user_id == user.id, UserServiceSubscription.service_type == service_type))
    if item is None or item.status != "active":
        raise HTTPException(status_code=403, detail="An active subscription is required")
    raw_key = "vc_" + secrets.token_urlsafe(32)
    item.api_key_prefix = raw_key[:12] + "..."
    item.api_key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    await db.commit()
    return {"api_key": raw_key, "api_key_prefix": item.api_key_prefix}


@router.put("/users/me/call-colleague-draft")
async def save_call_colleague_draft(body: CallColleagueDraftRequest,
                                    user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    subscription = await db.scalar(select(UserServiceSubscription).where(
        UserServiceSubscription.user_id == user.id,
        UserServiceSubscription.service_type == "call_colleague"))
    if subscription is None:
        raise HTTPException(status_code=409, detail="Select a Call Colleague plan first")
    config = body.configuration
    business_name = config.get("businessName")
    if not isinstance(business_name, str) or not business_name.strip():
        raise HTTPException(status_code=422, detail="Business name is required")
    plan_tier = config.get("planTier")
    plan = {"growth": "pro", "starter": "starter", "enterprise": "enterprise"}.get(plan_tier) if isinstance(plan_tier, str) else None
    if plan != subscription.plan:
        raise HTTPException(status_code=422, detail="Draft plan does not match the selected service plan")
    allowed = {"businessName", "industry", "customIndustry", "timezone", "operatingHours", "services", "departments",
               "knowledgeFaqs", "voicePersona", "llmProvider", "llmModel", "googleCalendarConnected", "calendarEmail",
               "telephonySetupType", "forwardingNumber", "selectedCarrierId", "isNumberVerified",
               "sipConfig", "planTier", "phoneCountry", "selectedPhoneNumber"}
    safe_configuration = {key: value for key, value in config.items() if key in allowed}
    draft = await db.get(CallColleagueOnboardingDraft, user.id)
    if draft is None:
        draft = CallColleagueOnboardingDraft(user_id=user.id, plan=subscription.plan,
                                             configuration=safe_configuration)
        db.add(draft)
    else:
        draft.plan = subscription.plan
        draft.configuration = safe_configuration
        draft.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return {"status": "saved", "plan": draft.plan, "updated_at": draft.updated_at.isoformat()}


@router.get("/users/me/call-colleague-draft")
async def get_call_colleague_draft(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    draft = await db.get(CallColleagueOnboardingDraft, user.id)
    if draft is None:
        raise HTTPException(status_code=404, detail="No saved Call Colleague setup")
    return {"plan": draft.plan, "configuration": draft.configuration,
            "updated_at": draft.updated_at.isoformat()}


@router.post("/users/me/api-key")
async def rotate_master_api_key(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    raw_key = "vc_master_" + secrets.token_urlsafe(32)
    user.master_api_key_prefix = raw_key[:16] + "..."
    user.master_api_key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    await db.commit()
    return {"api_key": raw_key, "api_key_prefix": user.master_api_key_prefix}


@router.get("/users/me/billing")
async def my_billing(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    rows = await db.execute(text("""
        SELECT id, created_at, action, service, cents, units, reference, related
        FROM ops_events
        WHERE customer = :customer AND action IN ('invoice', 'payment', 'topup', 'refund')
        ORDER BY created_at DESC, id DESC
    """), {"customer": user.id})
    return [dict(row) for row in rows.mappings()]
