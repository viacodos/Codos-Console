import hashlib
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import create_access_token, get_current_active_user, hash_password, verify_password
from app.models.user import User, UserServiceSubscription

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


def user_profile(user: User) -> dict:
    return {"id": user.id, "full_name": user.full_name, "email": user.email,
            "country": user.country, "contact_number": user.contact_number,
            "auth_provider": user.auth_provider, "role": user.role,
            "account_status": user.account_status, "created_at": user.created_at.isoformat()}


def service_payload(item: UserServiceSubscription) -> dict:
    return {"service_type": item.service_type, "status": item.status, "plan": item.plan,
            "api_key_prefix": item.api_key_prefix, "created_at": item.created_at.isoformat()}


@router.post("/auth/register", status_code=201)
async def register(body: RegisterRequest, db: AsyncSession = Depends(get_db)):
    email = body.email.lower()
    if not body.full_name.strip():
        raise HTTPException(status_code=422, detail="Full name is required")
    if await db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(status_code=409, detail="Email already registered")
    user = User(full_name=body.full_name.strip(), email=email, password_hash=hash_password(body.password),
                country=body.country.strip(), contact_number=body.contact_number.strip())
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": user_profile(user)}


@router.post("/auth/login")
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)):
    user = await db.scalar(select(User).where(User.email == body.email.lower()))
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if user.account_status != "active":
        raise HTTPException(status_code=403, detail="Account suspended")
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": user_profile(user)}


@router.get("/users/me/dashboard")
async def my_dashboard(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    subscriptions = (await db.scalars(select(UserServiceSubscription).where(UserServiceSubscription.user_id == user.id))).all()
    return {"profile": user_profile(user), "role": user.role,
            "services": {item.service_type: service_payload(item) for item in subscriptions},
            "onboarded_services": [item.service_type for item in subscriptions if item.status == "active"],
            "master_api_key_prefix": user.master_api_key_prefix,
            "features": [{"service_type": "call_colleague", "name": "Call Colleague", "href": "/console?tab=voice"},
                         {"service_type": "skybeak", "name": "SkyBeak AI Models", "href": "/models"}]}


@router.post("/users/me/onboard/{service_type}")
async def onboard(service_type: Literal["skybeak", "call_colleague"], body: OnboardRequest,
                  user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    plan = body.plan.strip().lower()
    if plan not in {"free", "starter", "pro", "enterprise"}:
        raise HTTPException(status_code=422, detail="Choose free, starter, pro, or enterprise")
    item = await db.scalar(select(UserServiceSubscription).where(
        UserServiceSubscription.user_id == user.id, UserServiceSubscription.service_type == service_type))
    if item is None:
        item = UserServiceSubscription(user_id=user.id, service_type=service_type, plan=plan)
        db.add(item)
    else:
        item.plan = plan
    item.status = "active" if plan == "free" else "pending_payment"
    if item.status == "pending_payment":
        item.api_key_prefix = None
        item.api_key_hash = None
    raw_key = None
    if item.status == "active" and item.api_key_hash is None:
        raw_key = "vc_" + secrets.token_urlsafe(32)
        item.api_key_prefix = raw_key[:12] + "..."
        item.api_key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    await db.commit()
    await db.refresh(item)
    return {"subscription": service_payload(item), "api_key": raw_key}


@router.post("/users/me/api-key")
async def rotate_master_api_key(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    raw_key = "vc_master_" + secrets.token_urlsafe(32)
    user.master_api_key_prefix = raw_key[:16] + "..."
    user.master_api_key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    await db.commit()
    return {"api_key": raw_key, "api_key_prefix": user.master_api_key_prefix}
