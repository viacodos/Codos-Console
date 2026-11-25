"""Plans, checkout and payment history for the ThumbsUp services.

DEMO billing: prices are placeholders and checkout records a "demo" payment without taking money
or asking for card details. When a real gateway (Stripe, PayHere, Azure Marketplace ...) is added,
only `checkout` changes: create the gateway session there and mark the payment paid from its webhook.
"""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import ApiError, get_current_user
from app.models import BillingPayment, BillingSubscription, User

router = APIRouter(prefix="/dashboard/billing", tags=["Dashboard: billing (demo)"])

PRODUCTS = ("email", "drive", "sheets")

# Demo prices in US cents per month. Change here; the console reads them from /plans.
PLANS: dict[str, list[dict]] = {
    "email": [
        {"id": "free", "name": "Free", "price_cents": 0, "features": ["3,000 emails / month", "1 sending domain", "Email logs for 3 days"]},
        {"id": "starter", "name": "Starter", "price_cents": 1500, "features": ["50,000 emails / month", "5 sending domains", "Templates & webhooks", "Logs for 30 days"]},
        {"id": "pro", "name": "Pro", "price_cents": 4900, "features": ["250,000 emails / month", "Unlimited domains", "Priority sending", "Logs for 90 days", "Email support"]},
    ],
    "drive": [
        {"id": "free", "name": "Free", "price_cents": 0, "features": ["1 project", "1 GB of files", "Daily sync"]},
        {"id": "starter", "name": "Starter", "price_cents": 900, "features": ["10 projects", "25 GB of files", "Sync every hour", "Public CDN links"]},
        {"id": "pro", "name": "Pro", "price_cents": 2900, "features": ["Unlimited projects", "200 GB of files", "Sync every 5 minutes", "Large file downloads", "Email support"]},
    ],
    "sheets": [
        {"id": "free", "name": "Free", "price_cents": 0, "features": ["1 sheet database", "5,000 rows", "1,000 API calls / day"]},
        {"id": "starter", "name": "Starter", "price_cents": 1200, "features": ["10 sheet databases", "100,000 rows", "50,000 API calls / day"]},
        {"id": "pro", "name": "Pro", "price_cents": 3900, "features": ["Unlimited databases", "1,000,000 rows", "500,000 API calls / day", "Email support"]},
    ],
}
PRODUCT_NAMES = {"email": "ThumbsUp Email", "drive": "ThumbsUp Drive Assets", "sheets": "ThumbsUp Sheets"}


def _plan(product: str, plan_id: str) -> dict:
    for p in PLANS.get(product, []):
        if p["id"] == plan_id:
            return p
    raise ApiError(404, "unknown_plan", "That plan does not exist.")


class Checkout(BaseModel):
    product: str = Field(pattern="^(email|drive|sheets)$")
    plan: str = Field(pattern="^(free|starter|pro)$")


def _sub_view(product: str, sub: BillingSubscription | None) -> dict:
    if sub is None:
        return {"product": product, "plan": "free", "price_cents": 0, "currency": "USD", "status": "active", "renews_at": None}
    return {
        "product": product,
        "plan": sub.plan,
        "price_cents": sub.price_cents,
        "currency": sub.currency,
        "status": sub.status,
        "renews_at": sub.renews_at,
    }


def _pay_view(p: BillingPayment) -> dict:
    return {
        "id": p.id,
        "product": p.product,
        "plan": p.plan,
        "amount_cents": p.amount_cents,
        "currency": p.currency,
        "status": p.status,
        "method": p.method,
        "description": p.description,
        "created_at": p.created_at,
    }


@router.get("/plans")
def list_plans():
    """Public: people can compare prices before they make an account."""
    return {
        "mode": settings.BILLING_MODE,
        "currency": "USD",
        "data": {k: [dict(p, currency="USD") for p in v] for k, v in PLANS.items()},
    }


@router.get("/subscriptions")
def list_subscriptions(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    subs = {s.product: s for s in db.scalars(select(BillingSubscription).where(BillingSubscription.user_id == user.id))}
    return {"data": [_sub_view(p, subs.get(p)) for p in PRODUCTS]}


@router.post("/checkout", status_code=201)
def checkout(body: Checkout, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if settings.BILLING_MODE != "demo":
        raise ApiError(503, "billing_disabled", "Online payment isn't available yet. Please contact Via Codos sales.")
    plan = _plan(body.product, body.plan)
    now = datetime.now(timezone.utc)
    sub = db.scalar(
        select(BillingSubscription).where(BillingSubscription.user_id == user.id, BillingSubscription.product == body.product)
    )
    current = sub.plan if sub else "free"
    if current == plan["id"]:
        raise ApiError(409, "already_on_plan", f"You're already on the {plan['name']} plan.")
    if sub is None:
        sub = BillingSubscription(user_id=user.id, product=body.product, plan="free")
        db.add(sub)
    sub.plan = plan["id"]
    sub.price_cents = plan["price_cents"]
    sub.status = "active"
    sub.renews_at = now + timedelta(days=30) if plan["price_cents"] else None
    sub.updated_at = now
    payment = None
    if plan["price_cents"]:
        payment = BillingPayment(
            user_id=user.id,
            product=body.product,
            plan=plan["id"],
            amount_cents=plan["price_cents"],
            description=f"{PRODUCT_NAMES[body.product]} · {plan['name']} plan · 1 month",
            created_at=now,
        )
        db.add(payment)
    db.commit()
    return {"subscription": _sub_view(body.product, sub), "payment": _pay_view(payment) if payment else None}


@router.get("/payments")
def list_payments(product: str | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = select(BillingPayment).where(BillingPayment.user_id == user.id)
    if product:
        if product not in PRODUCTS:
            raise ApiError(422, "invalid_product", "Unknown service.")
        q = q.where(BillingPayment.product == product)
    rows = db.scalars(q.order_by(BillingPayment.created_at.desc()).limit(200)).all()
    return {"data": [_pay_view(p) for p in rows]}
