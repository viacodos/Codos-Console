from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.users import service_payload, user_profile
from app.core.config import settings
from app.core.database import get_db
from app.core.security import require_admin
from app.models.skybeak import BaseModelCatalog
from app.models.user import User, UserServiceSubscription

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])


class UserUpdate(BaseModel):
    role: Literal["user", "admin"] | None = None
    account_status: Literal["active", "suspended"] | None = None


async def _user_rows(db: AsyncSession) -> list[dict]:
    users = (await db.scalars(select(User).order_by(User.created_at.desc()))).all()
    subscriptions = (await db.scalars(select(UserServiceSubscription))).all()
    services_by_user: dict[str, list[dict]] = {}
    for item in subscriptions:
        services_by_user.setdefault(item.user_id, []).append(service_payload(item))
    return [{**user_profile(user), "services": services_by_user.get(user.id, []),
             "onboarded_services": [service["service_type"] for service in services_by_user.get(user.id, []) if service["status"] == "active"]}
            for user in users]


@router.get("/overview")
async def overview(db: AsyncSession = Depends(get_db)):
    total_users = await db.scalar(select(func.count(User.id))) or 0
    active_counts = {}
    for service in ("skybeak", "call_colleague"):
        active_counts[service] = await db.scalar(select(func.count(func.distinct(UserServiceSubscription.user_id)))
            .join(User, User.id == UserServiceSubscription.user_id)
            .where(UserServiceSubscription.service_type == service,
                   UserServiceSubscription.status == "active", User.account_status == "active")) or 0
    models = (await db.scalars(select(BaseModelCatalog.name).where(BaseModelCatalog.is_active.is_(True)))).all()
    recent = (await db.scalars(select(UserServiceSubscription).order_by(UserServiceSubscription.created_at.desc()).limit(8))).all()
    return {"total_users": total_users, "active_users": active_counts,
            "skybeak": {"status": "available" if models else "unavailable", "available_models": models,
                        "active_users": active_counts["skybeak"]},
            "call_colleague": {"status": "configured" if settings.VAPI_PRIVATE_API_KEY else "configuration_required",
                               "voice_latency_ms": None, "sla_status": "unknown", "active_users": active_counts["call_colleague"]},
            "recent_activity": [{"service_type": item.service_type, "user_id": item.user_id,
                                 "status": item.status, "created_at": item.created_at.isoformat()} for item in recent]}


@router.get("/users")
async def list_users(db: AsyncSession = Depends(get_db)):
    return {"users": await _user_rows(db)}


@router.patch("/users/{user_id}")
async def update_user(user_id: str, body: UserUpdate, admin: User = Depends(require_admin),
                      db: AsyncSession = Depends(get_db)):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    if await db.scalar(text("select 1 from ops_staff where user_id=:id"), {"id": user_id}):
        raise HTTPException(409, "Manage staff access in admin settings.")
    if user.id == admin.id and (body.role == "user" or body.account_status == "suspended"):
        raise HTTPException(status_code=409, detail="You cannot remove your own admin access")
    if body.role is not None:
        user.role = body.role
    if body.account_status is not None:
        user.account_status = body.account_status
    await db.commit()
    await db.refresh(user)
    services = (await db.scalars(select(UserServiceSubscription).where(UserServiceSubscription.user_id == user.id))).all()
    return {**user_profile(user), "services": [service_payload(item) for item in services],
            "onboarded_services": [item.service_type for item in services if item.status == "active"]}
