"""Call Colleague checkout and signed payment notifications."""
from datetime import datetime, timedelta, timezone
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select, update, text
from standardwebhooks.webhooks import Webhook, WebhookVerificationError

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.call_colleague import CcBillingEvent, CcMinuteRecharge, CcTenant
from app.models.user import UserServiceSubscription
from app.services.voice_access import TIERS, active_tier, subscription_for, latest_period
from app.services.voice_catalog import RECHARGE_PACK_CATALOG

router = APIRouter()
PREFIX = "/call-colleague/billing"


class Checkout(BaseModel):
    plan: Literal["starter", "pro", "enterprise"]
    cycle: Literal["monthly", "annual"]


class Recharge(BaseModel):
    agentId: str
    packId: Literal["recharge_100", "recharge_250", "recharge_500"]


def configured():
    products = settings.CC_POLAR_PRODUCTS
    return bool(settings.CC_POLAR_TOKEN and settings.CC_POLAR_WEBHOOK_SECRET
                and products and all(products.values()) and len(set(products.values())) == len(products))


async def polar_session(user, sku=None, agent=None):
    if not configured() or (sku and sku not in settings.CC_POLAR_PRODUCTS):
        raise HTTPException(503, "Online billing is unavailable. Your setup is saved.")
    host = "api.polar.sh" if settings.CC_ENVIRONMENT == "production" else "sandbox-api.polar.sh"
    payload = {"external_customer_id": user.id}
    path = "customer-sessions"
    if sku:
        path = "checkouts"
        payload.update(products=[settings.CC_POLAR_PRODUCTS[sku]], customer_email=user.email,
                       success_url=settings.FRONTEND_URL.rstrip("/") + "/console?tab=voice",
                       metadata={"cc_agent": agent} if agent else {})
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            res = await client.post(f"https://{host}/v1/{path}/", json=payload,
                                    headers={"Authorization": f"Bearer {settings.CC_POLAR_TOKEN}"})
            res.raise_for_status()
            return {"url": res.json()["url" if sku else "customer_portal_url"]}
    except (httpx.HTTPError, KeyError, ValueError):
        raise HTTPException(502, "Could not start a billing session. Please retry.")


@router.get(PREFIX + "/subscription")
async def subscription(user=Depends(get_current_active_user), db=Depends(get_db)):
    sub = await subscription_for(db, user.id)
    event = await latest_period(db, user.id)
    return {"status": sub.status if sub else "inactive", "plan": sub.plan if sub else None,
            "periodEnd": event.period_end if event else None, "configured": configured()}


@router.post(PREFIX + "/checkout")
async def checkout(body: Checkout, user=Depends(get_current_active_user), db=Depends(get_db)):
    sub = await subscription_for(db, user.id)
    if not sub or sub.status != "pending_billing" or sub.plan != body.plan:
        raise HTTPException(409, "Save a pending plan before checkout")
    return await polar_session(user, f"{body.plan}_{body.cycle}")


@router.post(PREFIX + "/portal")
async def portal(user=Depends(get_current_active_user)):
    return await polar_session(user)


@router.post(PREFIX + "/recharge")
async def recharge(body: Recharge, user=Depends(get_current_active_user), db=Depends(get_db)):
    await active_tier(db, user.id)
    tenant = await db.get(CcTenant, body.agentId)
    if not tenant or tenant.user_id != user.id:
        raise HTTPException(404, "Agent not found")
    return await polar_session(user, body.packId, tenant.id)


def utc(raw):
    return datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)


async def record_order(db, data, owner, pack):
    cents = data.get("total_amount")
    valid = str(data.get("currency")).lower() == "usd" and type(cents) is int and cents >= 0
    await db.execute(text("""insert into ops_events
        (actor,action,customer,service,cents,units,source,reference,request_id,reason)
        values('polar',:kind,:owner,'call_colleague',:amount,:units,'polar',:ref,:key,:reason)
        on conflict do nothing"""), dict(kind=("topup" if pack else "payment") if valid else "reconcile",
        owner=owner, amount=cents if valid else None, units=pack["minutes"] if pack else None,
        ref=data["id"], key="polar:"+data["id"], reason="Verified order" if valid else "Verify currency and total"))


@router.post("/webhooks/call-colleague/polar")
async def payment(request: Request, db=Depends(get_db)):
    if not configured():
        raise HTTPException(503, "Billing disabled")
    try:
        event = Webhook(settings.CC_POLAR_WEBHOOK_SECRET.encode()).verify(
            await request.body(), dict(request.headers))
    except (WebhookVerificationError, ValueError):
        raise HTTPException(401, "Invalid billing event")
    data, kind = event["data"], event["type"]
    sku = next((key for key, pid in settings.CC_POLAR_PRODUCTS.items()
                if data.get("product_id") == pid), None)
    owner = (data.get("customer") or {}).get("external_id")
    if not sku or not owner:
        return {"ignored": True}
    pack = RECHARGE_PACK_CATALOG.get(sku)
    if kind == "order.paid" and settings.OPS_WRITES and not pack:
        await record_order(db, data, owner, None)
        await db.commit()
        return {"received": True}
    if pack and kind != "order.paid":
        return {"ignored": True}
    if not pack and kind not in {"subscription.active", "subscription.updated", "subscription.revoked",
                                "subscription.canceled", "subscription.past_due", "subscription.uncanceled"}:
        return {"ignored": True}
    sub = await db.scalar(select(UserServiceSubscription).where(
        UserServiceSubscription.user_id == owner, UserServiceSubscription.service_type == "call_colleague"
    ).with_for_update())
    if not sub:
        raise HTTPException(409, "Missing billing account")
    key = "order:" + data["id"] if pack else request.headers["webhook-id"]
    if await db.get(CcBillingEvent, key):
        return {"duplicate": True}
    when = utc(event["timestamp"])
    record = CcBillingEvent(id=key, kind=kind, owner=owner, reference=data["id"], occurred_at=when)
    if pack:
        agent = await db.get(CcTenant, (data.get("metadata") or {}).get("cc_agent"))
        if not agent or agent.user_id != owner:
            raise HTTPException(409, "Unmatched recharge")
        if settings.OPS_WRITES:
            await record_order(db, data, owner, pack)
        db.add(CcMinuteRecharge(tenant_id=agent.id, pack_id=sku, pack_name=pack["name"],
                                price_usd=pack["price"], minutes=pack["minutes"],
                                expires_at=when + timedelta(days=90), created_at=when))
    else:
        previous = await latest_period(db, owner)
        if previous and (previous.occurred_at >= when or
                         (previous.reference != data["id"] and kind != "subscription.active")):
            return {"ignored": True}
        plan = sku.split("_")[0]
        if plan not in TIERS:
            raise HTTPException(422, "Unknown subscription product")
        record.period_start = utc(data["current_period_start"])
        record.period_end = utc(data["current_period_end"])
        sub.plan = plan
        sub.status = "active" if data["status"] == "active" and record.period_end > datetime.utcnow() else "pending_billing"
        await db.execute(update(CcTenant).where(CcTenant.user_id == owner).values(plan_tier=TIERS[plan]))
    db.add(record)
    await db.commit()
    return {"received": True}
