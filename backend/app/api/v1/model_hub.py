"""Model-specific purchases and inference for the public Model Hub."""
from typing import Literal
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_active_user, hash_api_key
from app.models.skybeak import ApiKey, BaseModelCatalog, ConfiguredModel, UsageLog
from app.models.user import User
from app.services.model_engine import model_engine
from app.services.prepaid import check_tokens

router = APIRouter(prefix="/model-hub")


class Purchase(BaseModel):
    plan: Literal["pay_as_you_go", "developer"]


class Prompt(BaseModel):
    input: str = Field(min_length=1, max_length=32000)
    system_prompt: str = Field(default="", max_length=8000)
    temperature: float = Field(default=0.7, ge=0, le=2)
    max_tokens: int = Field(default=512, ge=1, le=4096)
    top_p: float = Field(default=0.9, gt=0, le=1)


def products_for(model_id):
    mapping = settings.MODEL_HUB_POLAR_PRODUCTS
    values = [product for plans in mapping.values() for product in plans.values()]
    if not settings.CC_POLAR_TOKEN or not all(values) or len(values) != len(set(values)) or (
            set(values) & set(settings.CC_POLAR_PRODUCTS.values())):
        raise HTTPException(503, "Model billing is unavailable")
    plans = mapping.get(model_id)
    if not plans:
        raise HTTPException(503, "Billing is unavailable for this model")
    return plans


async def polar(method, path, **kwargs):
    host = "api.polar.sh" if settings.CC_ENVIRONMENT == "production" else "sandbox-api.polar.sh"
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            response = await client.request(method, f"https://{host}/v1/{path}",
                headers={"Authorization": f"Bearer {settings.CC_POLAR_TOKEN}"}, **kwargs)
            if method == "GET" and response.status_code == 404:
                return {"active_subscriptions": []}
            response.raise_for_status()
            return response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Model billing is temporarily unavailable") from None


async def active_plan(user_id, plans):
    state = await polar("GET", f"customers/external/{quote(user_id, safe='')}/state")
    active = {sub["product_id"] for sub in state["active_subscriptions"] if sub["status"] == "active"}
    return next((plan for plan, product in plans.items() if product in active), None)


@router.post("/{model_id}/checkout")
async def checkout(model_id: str, body: Purchase, user=Depends(get_current_active_user), db=Depends(get_db)):
    if not await db.get(BaseModelCatalog, model_id):
        raise HTTPException(404, "Model unavailable")
    plans = products_for(model_id)
    current = await active_plan(user.id, plans)
    if current:
        return {"active_plan": current}
    product = plans.get(body.plan)
    if not product:
        raise HTTPException(503, "This plan is unavailable")
    checkout = await polar("POST", "checkouts/", json={
        "products": [product], "external_customer_id": user.id, "customer_email": user.email,
        "metadata": {"model_id": model_id, "plan": body.plan},
        "success_url": settings.FRONTEND_URL.rstrip("/") + "/models",
    })
    return {"url": checkout["url"]}


async def generate(model_id, body, user_id, db, channel, usage_model_id):
    model = await db.get(BaseModelCatalog, model_id)
    if not model:
        raise HTTPException(404, "Model unavailable")
    if not await active_plan(user_id, products_for(model_id)):
        raise HTTPException(402, "An active plan for this model is required")
    if settings.INFERENCE_MODE not in {"remote_worker", "local_gpu"}:
        raise HTTPException(503, "Live inference is unavailable")
    await check_tokens(db, user_id, body.max_tokens)
    try:
        result = await model_engine.generate(base_model=model, user_query=body.input,
            system_prompt=body.system_prompt or model.default_system_prompt, context_passages=[],
            chat_history=[], temperature=body.temperature, max_new_tokens=body.max_tokens, top_p=body.top_p)
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(503, "Inference provider unavailable") from exc
    await check_tokens(db, user_id, result["prompt_tokens"] + result["completion_tokens"], lock=True)
    db.add(UsageLog(user_id=user_id, configured_model_id=usage_model_id, channel=channel,
        prompt_tokens=result["prompt_tokens"], completion_tokens=result["completion_tokens"],
        latency_ms=result["latency_ms"], status_code=200))
    await db.commit()
    return result


@router.post("/{model_id}/playground")
async def playground(model_id: str, body: Prompt, user=Depends(get_current_active_user), db=Depends(get_db)):
    return await generate(model_id, body, user.id, db, "web_chat", model_id)


@router.post("/{model_id}/invoke")
async def invoke(model_id: str, body: Prompt, authorization: str = Header(default=""), db=Depends(get_db)):
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(401, "A SkyBeak API key is required")
    binding = await db.scalar(select(ConfiguredModel).join(ApiKey, ApiKey.configured_model_id == ConfiguredModel.id)
        .join(User, User.id == ApiKey.user_id).where(ApiKey.key_hash == hash_api_key(token),
            ApiKey.is_active.is_(True), User.account_status == "active",
            ConfiguredModel.user_id == User.id, ConfiguredModel.base_model_id == model_id))
    if not binding:
        raise HTTPException(403, "This key cannot invoke the selected model")
    return await generate(model_id, body, binding.user_id, db, "external_api", binding.id)
