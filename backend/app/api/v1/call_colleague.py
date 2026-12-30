from collections import defaultdict
from datetime import datetime
import logging
import random
import time
from typing import Any, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.services.voice_limits import consume
from app.services.voice_provision import checkpoint, operation, purchase
from app.api.v1.voice_billing import router as billing_router
from app.services.voice_usage import _compute_call_billed_minutes
from app.services.voice_access import active_tier, require_phone, require_voice
from app.core.database import get_db
from app.core.security import get_current_active_user, require_admin, require_admin_reader
from app.models.user import CallColleagueOnboardingDraft, User, UserServiceSubscription
from app.models.call_colleague import CcProvisionOperation, CcQuotaPause, CcArchivedUsage, CcCallLog, CcDepartment, CcKnowledgeFaq, CcMinuteRecharge, CcOperatingHour, CcService, CcTenant
from app.services import twilio_telephony
from app.services.vapi_service import bind_vapi_phone_number, build_vapi_assistant_dto, create_vapi_assistant, delete_vapi_assistant, is_llm_model_allowed_for_plan, resolve_vapi_llm_model, set_vapi_phone_number_route, update_vapi_assistant
from app.api.v1.voice_common import _find_tenant, _get_client_ip, _get_tenant_monthly_credit_state, _get_webhook_url, _is_admin, _require_tenant_access, _serialize_tenant, _tenant_load_options
from app.api.v1.voice_calls import router as voice_calls_router
from app.api.v1.voice_appointments import router as voice_appointments_router
from app.api.v1.voice_telephony import router as voice_telephony_router
from app.api.v1.voice_developer import router as voice_developer_router
from app.api.v1.voice_reports import router as voice_reports_router

router = APIRouter(tags=["CallColleague.ai"])
router.include_router(billing_router)
router.include_router(voice_calls_router)
router.include_router(voice_appointments_router)
router.include_router(voice_telephony_router)
router.include_router(voice_developer_router)
router.include_router(voice_reports_router)
logger = logging.getLogger(__name__)


_sandbox_ip_hits: dict[str, list[float]] = defaultdict(list)


def _check_and_record_sandbox_rate_limit(client_ip: str) -> tuple[bool, int, int]:
    """Enforces a sliding-window per-IP limit on Step 5 free voice sandbox calls."""
    now = time.time()
    window = settings.SANDBOX_RATE_LIMIT_WINDOW_SECONDS
    limit = settings.SANDBOX_RATE_LIMIT_MAX_PER_DAY
    cutoff = now - window

    # Opportunistically prune stale entries if cache grows large
    if len(_sandbox_ip_hits) > 512:
        for ip in list(_sandbox_ip_hits.keys()):
            kept = [ts for ts in _sandbox_ip_hits[ip] if ts > cutoff]
            if kept:
                _sandbox_ip_hits[ip] = kept
            else:
                _sandbox_ip_hits.pop(ip, None)

    hits = [ts for ts in _sandbox_ip_hits.get(client_ip, []) if ts > cutoff]
    if len(hits) >= limit:
        _sandbox_ip_hits[client_ip] = hits
        retry_after = max(1, int(window - (now - hits[0])))
        return False, 0, retry_after

    hits.append(now)
    _sandbox_ip_hits[client_ip] = hits
    remaining = max(0, limit - len(hits))
    return True, remaining, 0


@router.post("/agents/sandbox-config")
async def compile_sandbox_config(request: Request, response: Response):
    """Compiles transient Step 1-5 wizard state into a capped Vapi WebRTC sandbox DTO."""
    client_ip = _get_client_ip(request)
    if settings.cc_live:
        remaining = await consume("sandbox", client_ip, settings.SANDBOX_RATE_LIMIT_MAX_PER_DAY,
                                  settings.SANDBOX_RATE_LIMIT_WINDOW_SECONDS)
        allowed, retry_after = True, 0
    else:
        allowed, remaining, retry_after = _check_and_record_sandbox_rate_limit(client_ip)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Daily free sandbox limit reached ({settings.SANDBOX_RATE_LIMIT_MAX_PER_DAY} "
                "voice tests per 24 hours). Deploy your agent to unlock live calls, or try again later."
            ),
            headers={"Retry-After": str(retry_after)},
        )

    payload = await request.json()
    webhook_url = f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague"
    dto = build_vapi_assistant_dto(payload, webhook_url)
    # The sandbox DTO is returned to an untrusted browser.
    for field in ("serverUrlSecret", "serverUrl", "server"):
        dto.pop(field, None)
    dto["artifactPlan"] = {"recordingEnabled": False}
    dto["maxDurationSeconds"] = settings.VAPI_SANDBOX_MAX_DURATION_SECONDS
    dto["silenceTimeoutSeconds"] = settings.VAPI_SILENCE_TIMEOUT_SECONDS
    response.headers["X-Sandbox-Remaining"] = str(remaining)
    response.headers["X-Sandbox-Limit"] = str(settings.SANDBOX_RATE_LIMIT_MAX_PER_DAY)
    return dto


@router.get("/call-colleague/runtime-flags")
async def get_call_colleague_runtime_flags():
    return {
        "devAutoActivatePlan": bool(settings.ALLOW_DEV_AUTO_ACTIVATE_PLAN),
        "devSelfRecharge": bool(settings.ALLOW_DEV_SELF_RECHARGE),
        "adminBypassEnabled": settings.CC_ENVIRONMENT == "development",
    }


@router.get("/agents")
async def list_agents(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    stmt = select(CcTenant).options(*_tenant_load_options())
    if not _is_admin(user):
        stmt = stmt.where(
            CcTenant.user_id == user.id
        )
    res = await db.execute(stmt.order_by(CcTenant.created_at.desc()))
    return {"agents": [_serialize_tenant(t) for t in res.scalars().all()]}


async def _provision_agent_for_user(
    db: AsyncSession,
    user: User,
    payload: dict[str, Any],
    *,
    consume_draft: bool = True,
) -> dict[str, Any]:
    """Provisions a Vapi assistant, binds telephony, creates CcTenant, and clears any consumed draft."""
    require_voice()
    for field, keys in {
        "operatingHours": ("day", "openTime", "closeTime"),
        "services": ("id", "name"),
        "departments": ("id", "name", "phoneNumber"),
        "knowledgeFaqs": ("id", "question", "answer"),
    }.items():
        if any(not all(key in row for key in keys) for row in payload.get(field, [])):
            raise HTTPException(422, f"Incomplete {field} configuration")
    if not _is_admin(user):
        payload = {**payload, "planTier": await active_tier(db, user.id)}
        provider, model = resolve_vapi_llm_model(payload)
        if not is_llm_model_allowed_for_plan(provider, model, payload["planTier"]):
            raise HTTPException(403, "Model unavailable on this subscription")
    if payload.get("selectedPhoneNumber") and not all((payload.get("byoTwilio") or {}).get(k) for k in ("accountSid", "authToken", "phoneNumber")):
        require_phone()
    business_name = (payload.get("businessName") or "").strip()
    if not business_name:
        raise HTTPException(
            status_code=400, detail="businessName is required to provision a Vapi agent."
        )

    webhook_url = f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague"
    assistant_dto = build_vapi_assistant_dto(payload, webhook_url)

    op = await operation(db, user.id, payload)
    if op.stage == "complete":
        existing = await db.get(CcTenant, op.assistant_id)
        if existing:
            return {"agentId": existing.id, "virtualPhoneNumber": existing.virtual_phone_number,
                    "sipEndpointUri": (existing.sip_config or {}).get("sipUri"),
                    "status": "active" if existing.agent_active else "paused"}
    if not op.assistant_id:
        await checkpoint(db, op, "creating")
        try:
            created = await create_vapi_assistant(assistant_dto)
        except (ValueError, RuntimeError) as exc:
            await checkpoint(db, op, "rejected")
            raise HTTPException(502, "Voice provider rejected the assistant configuration") from exc
        op.assistant_id = created["id"]
        await checkpoint(db, op, "created")
    agent_id = op.assistant_id

    # Phone number or SIP binding
    random_digits = random.randint(1000, 9999)
    telephony_type = payload.get("telephonySetupType", "new_dedicated_number")
    selected_phone = (payload.get("selectedPhoneNumber") or "").strip()
    phone_country = (payload.get("phoneCountry") or "US").upper()
    byo_twilio = payload.get("byoTwilio") or {}
    assigned_number = (
        selected_phone
        or (
            f"+1 (888) 412-{random_digits}"
            if telephony_type == "new_dedicated_number"
            else f"+1 (800) 945-{random_digits}"
        )
    )
    vapi_phone_id: Optional[str] = None
    twilio_phone_sid: Optional[str] = None
    sip_cfg = payload.get("sipConfig") or {"sipUri": "", "authUsername": "", "transport": "TLS"}
    sip_endpoint_uri = (
        sip_cfg.get("sipUri") or f"sip:{agent_id}@sip.vapi.ai;transport=tls"
        if telephony_type == "sip_pbx_trunk"
        else None
    )

    if telephony_type in ("new_dedicated_number", "call_forwarding"):
        byo_sid = (byo_twilio.get("accountSid") or "").strip()
        byo_token = (byo_twilio.get("authToken") or "").strip()
        byo_num = (byo_twilio.get("phoneNumber") or "").strip()
        number = None
        credentials = {}
        if byo_sid and byo_token and byo_num:
            number = byo_num
            credentials = {"twilio_sid": byo_sid, "twilio_token": byo_token}
        elif selected_phone:
            purchased = await purchase(db, op, selected_phone, phone_country, business_name)
            twilio_phone_sid = purchased.get("sid")
            if purchased["mode"] == "twilio":
                number = purchased["phoneNumber"]
        if not op.phone_id:
            await checkpoint(db, op, "binding")
            phone_data = await bind_vapi_phone_number(
                agent_id, business_name, phone_number=number, server_url=webhook_url, **credentials
            )
            if phone_data and phone_data.get("id"):
                op.phone_id = phone_data["id"]
                op.number = number or phone_data.get("number")
                await checkpoint(db, op, "bound")
            elif settings.cc_live or twilio_phone_sid:
                await checkpoint(db, op, "bind_failed")
                raise HTTPException(502, "Phone connection failed. Retry with the same setup to reuse the purchase.")
        vapi_phone_id = op.phone_id
        assigned_number = op.number or ("" if settings.cc_live else assigned_number)
    elif settings.cc_live:
        assigned_number = ""

    resolved_llm_provider, resolved_llm_model = resolve_vapi_llm_model(payload)

    tenant = CcTenant(
        id=agent_id,
        user_id=user.id,
        email=user.email,
        business_name=business_name,
        industry=payload.get("industry", "salon"),
        custom_industry=(str(payload.get("customIndustry") or "").strip()[:120] or None),
        timezone=payload.get("timezone", "America/New_York"),
        plan_tier=payload.get("planTier", "growth"),
        agent_active=True,
        voice_persona=payload.get("voicePersona") or {},
        llm_provider=resolved_llm_provider,
        llm_model=resolved_llm_model,
        vapi_assistant_id=agent_id,
        vapi_phone_number_id=vapi_phone_id,
        virtual_phone_number=assigned_number,
        twilio_phone_sid=twilio_phone_sid,
        phone_country=phone_country,
        telephony_setup_type=telephony_type,
        forwarding_number=payload.get("forwardingNumber", ""),
        selected_carrier_id=payload.get("selectedCarrierId", "dialog_sl"),
        is_number_verified=not settings.cc_live and bool(payload.get("isNumberVerified", False)),
        sip_config=sip_cfg,
        google_calendar_connected=False,  # only true after a real OAuth connect
        calendar_email="",
    )
    db.add(tenant)
    await db.flush()

    for h in payload.get("operatingHours") or []:
        db.add(
            CcOperatingHour(
                id=f"{agent_id}_{h['day']}"[:64],
                tenant_id=agent_id,
                day=h["day"],
                open_time=h["openTime"],
                close_time=h["closeTime"],
                is_closed=bool(h.get("isClosed", False)),
            )
        )

    for s in payload.get("services") or []:
        db.add(
            CcService(
                id=f"{agent_id}_{s['id']}"[:64],
                tenant_id=agent_id,
                name=s["name"],
                staff_member=s.get("staffMember"),
                price=float(s.get("price", 0)),
                duration_minutes=int(s.get("durationMinutes", 30)),
                description=s.get("description", ""),
            )
        )

    for d in payload.get("departments") or []:
        raw_digit = str(d.get("keypadDigit") or "").strip()[:4]
        db.add(
            CcDepartment(
                id=f"{agent_id}_{d['id']}"[:64],
                tenant_id=agent_id,
                name=d["name"],
                phone_number=d["phoneNumber"],
                description=d.get("description", ""),
                keypad_digit=raw_digit or None,
            )
        )

    for f in payload.get("knowledgeFaqs") or []:
        db.add(
            CcKnowledgeFaq(
                id=f"{agent_id}_{f['id']}"[:64],
                tenant_id=agent_id,
                category=f.get("category", "policy"),
                question=f["question"],
                answer=f["answer"],
            )
        )

    op.stage = "complete"
    if consume_draft:
        await db.execute(
            delete(CallColleagueOnboardingDraft).where(
                CallColleagueOnboardingDraft.user_id == user.id
            )
        )

    await db.commit()

    return {
        "agentId": agent_id,
        "virtualPhoneNumber": assigned_number,
        "sipEndpointUri": sip_endpoint_uri,
        "status": "active",
    }


async def auto_provision_user_draft(
    db: AsyncSession, target_user: User
) -> Optional[dict[str, Any]]:
    """Idempotently provisions a user's saved Step 6 draft when billing becomes active."""
    draft = await db.scalar(
        select(CallColleagueOnboardingDraft).where(
            CallColleagueOnboardingDraft.user_id == target_user.id
        )
    )
    if draft is None or not isinstance(draft.configuration, dict):
        return None
    business_name = (draft.configuration.get("businessName") or "").strip()
    if not business_name:
        return None

    existing = await db.scalar(
        select(CcTenant).where(
            CcTenant.user_id == target_user.id,
            CcTenant.business_name == business_name,
        )
    )
    if existing is not None:
        await db.delete(draft)
        await db.commit()
        return {
            "agentId": existing.id,
            "virtualPhoneNumber": existing.virtual_phone_number,
            "status": "active",
            "alreadyProvisioned": True,
        }

    try:
        return await _provision_agent_for_user(
            db, target_user, draft.configuration, consume_draft=True
        )
    except Exception as exc:
        detail = getattr(exc, "detail", None) or str(exc)
        logger.warning(
            "Auto-provisioning after activation failed for user %s: %s",
            target_user.id,
            detail,
        )
        return {"status": "failed", "error": str(detail)}


class AgentConfiguration(BaseModel):
    model_config = ConfigDict(extra="allow", str_strip_whitespace=True)
    businessName: str = Field(min_length=1, max_length=160)
    planTier: Literal["starter", "growth", "enterprise"] = "growth"
    telephonySetupType: Literal["new_dedicated_number", "call_forwarding", "sip_pbx_trunk"] = "new_dedicated_number"
    operatingHours: list[dict] = Field(default_factory=list)
    services: list[dict] = Field(default_factory=list)
    departments: list[dict] = Field(default_factory=list)
    knowledgeFaqs: list[dict] = Field(default_factory=list)


class AgentPatch(AgentConfiguration):
    businessName: str = Field(default="", min_length=1, max_length=160)
    agentActive: StrictBool = False


class ProvisionResult(BaseModel):
    agentId: str
    virtualPhoneNumber: str | None
    sipEndpointUri: str | None = None
    status: str


@router.post("/agents/provision", status_code=status.HTTP_201_CREATED, response_model=ProvisionResult)
async def provision_agent(request: AgentConfiguration, db: AsyncSession = Depends(get_db),
                          user: User = Depends(get_current_active_user)):
    payload = request.model_dump(exclude_unset=True)
    if not _is_admin(user):
        if settings.ALLOW_DEV_AUTO_ACTIVATE_PLAN:
            plan_map = {"growth": "pro", "starter": "starter", "enterprise": "enterprise"}
            target_plan = plan_map.get(str(payload.get("planTier") or "").lower(), "pro")
            sub = await db.scalar(select(UserServiceSubscription).where(
                UserServiceSubscription.user_id == user.id,
                UserServiceSubscription.service_type == "call_colleague"))
            if sub is None:
                db.add(UserServiceSubscription(
                    user_id=user.id,
                    service_type="call_colleague",
                    plan=target_plan,
                    status="active",
                ))
            else:
                sub.plan = target_plan
                sub.status = "active"
            await db.commit()
        else:
            subscription = await db.scalar(select(UserServiceSubscription).where(
                UserServiceSubscription.user_id == user.id,
                UserServiceSubscription.service_type == "call_colleague",
                UserServiceSubscription.status == "active"))
            if subscription is None:
                raise HTTPException(status_code=403, detail="An active Call Colleague subscription is required")
    return await _provision_agent_for_user(db, user, payload, consume_draft=True)


@router.get("/agents/{agent_id}")
async def get_agent(
    agent_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    tenant = await _require_tenant_access(db, agent_id, user)
    return _serialize_tenant(tenant)


@router.patch("/agents/{agent_id}")
async def update_agent(
    agent_id: str,
    request: AgentPatch,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    tenant = await _require_tenant_access(db, agent_id, user)
    updates = request.model_dump(exclude_unset=True)

    if "businessName" in updates:
        tenant.business_name = updates["businessName"]
    if "industry" in updates:
        tenant.industry = updates["industry"]
    if "customIndustry" in updates:
        tenant.custom_industry = (
            str(updates["customIndustry"] or "").strip()[:120] or None
        )
    if "timezone" in updates:
        tenant.timezone = updates["timezone"]
    if not _is_admin(user):
        updates.pop("planTier", None)
        if updates.get("agentActive") or "llmProvider" in updates or "llmModel" in updates:
            tenant.plan_tier = await active_tier(db, tenant.user_id)
    elif "planTier" in updates:
        tenant.plan_tier = updates["planTier"]
    agent_active_changed = False
    if "agentActive" in updates:
        requested_active = bool(updates["agentActive"])
        if requested_active and not tenant.agent_active:
            credit = await _get_tenant_monthly_credit_state(db, tenant)
            if credit["exhausted"]:
                raise HTTPException(
                    status_code=402,
                    detail=(
                        f"Cannot activate agent: monthly voice credit limit reached "
                        f"({credit['usedMinutes']}/{credit['effectiveLimitMinutes']} mins). "
                        "Add a minute top-up pack first."
                    ),
                )
        if bool(tenant.agent_active) != requested_active:
            agent_active_changed = True
        await db.execute(delete(CcQuotaPause).where(CcQuotaPause.id == tenant.id))
        tenant.agent_active = requested_active
    if "voicePersona" in updates:
        tenant.voice_persona = updates["voicePersona"]
    effective_tier = str(updates.get("planTier") or tenant.plan_tier or "growth").strip().lower()
    if "llmProvider" in updates or "llmModel" in updates:
        next_provider = str(
            updates.get("llmProvider") or tenant.llm_provider or "openai"
        ).strip().lower()
        next_model = str(
            updates.get("llmModel") or tenant.llm_model or "gpt-4o-mini"
        ).strip()
        if not _is_admin(user) and not is_llm_model_allowed_for_plan(
            next_provider, next_model, effective_tier
        ):
            raise HTTPException(
                status_code=403,
                detail="This flagship AI model requires the Growth ($199/mo) or Pro Enterprise ($399/mo) plan.",
            )
        tenant.llm_provider = next_provider
        tenant.llm_model = next_model
    elif (
        effective_tier == "starter"
        and not _is_admin(user)
        and not is_llm_model_allowed_for_plan(
            tenant.llm_provider or "openai",
            tenant.llm_model or "gpt-4o-mini",
            effective_tier,
        )
    ):
        tenant.llm_provider = "openai"
        tenant.llm_model = "gpt-4o-mini"
    if "virtualPhoneNumber" in updates and not settings.cc_live:
        tenant.virtual_phone_number = updates["virtualPhoneNumber"]
    if "telephonySetupType" in updates and updates["telephonySetupType"]:
        tenant.telephony_setup_type = str(updates["telephonySetupType"]).strip()[:40]
    if "forwardingNumber" in updates:
        forwarding = str(updates["forwardingNumber"] or "").strip()[:40]
        if forwarding != tenant.forwarding_number:
            tenant.is_number_verified = False
        tenant.forwarding_number = forwarding
    if "selectedCarrierId" in updates and updates["selectedCarrierId"]:
        tenant.selected_carrier_id = str(updates["selectedCarrierId"]).strip()[:64]
    if "isNumberVerified" in updates and not settings.cc_live:
        tenant.is_number_verified = bool(updates["isNumberVerified"])

    if "operatingHours" in updates and isinstance(updates["operatingHours"], list):
        await db.execute(
            delete(CcOperatingHour).where(CcOperatingHour.tenant_id == tenant.id)
        )
        for h in updates["operatingHours"]:
            db.add(
                CcOperatingHour(
                    id=f"{tenant.id}_{h['day']}"[:64],
                    tenant_id=tenant.id,
                    day=h["day"],
                    open_time=h["openTime"],
                    close_time=h["closeTime"],
                    is_closed=bool(h.get("isClosed", False)),
                )
            )

    if "services" in updates and isinstance(updates["services"], list):
        await db.execute(delete(CcService).where(CcService.tenant_id == tenant.id))
        for s in updates["services"]:
            db.add(
                CcService(
                    id=f"{tenant.id}_{s['id']}"[:64],
                    tenant_id=tenant.id,
                    name=s["name"],
                    staff_member=s.get("staffMember"),
                    price=float(s.get("price", 0)),
                    duration_minutes=int(s.get("durationMinutes", 30)),
                    description=s.get("description", ""),
                )
            )

    if "departments" in updates and isinstance(updates["departments"], list):
        await db.execute(
            delete(CcDepartment).where(CcDepartment.tenant_id == tenant.id)
        )
        for d in updates["departments"]:
            raw_digit = str(d.get("keypadDigit") or "").strip()[:4]
            db.add(
                CcDepartment(
                    id=f"{tenant.id}_{d['id']}"[:64],
                    tenant_id=tenant.id,
                    name=d["name"],
                    phone_number=d["phoneNumber"],
                    description=d.get("description", ""),
                    keypad_digit=raw_digit or None,
                )
            )

    if "knowledgeFaqs" in updates and isinstance(updates["knowledgeFaqs"], list):
        await db.execute(
            delete(CcKnowledgeFaq).where(CcKnowledgeFaq.tenant_id == tenant.id)
        )
        for f in updates["knowledgeFaqs"]:
            db.add(
                CcKnowledgeFaq(
                    id=f"{tenant.id}_{f['id']}"[:64],
                    tenant_id=tenant.id,
                    category=f.get("category", "policy"),
                    question=f["question"],
                    answer=f["answer"],
                )
            )

    tenant_id = tenant.id
    await db.commit()
    db.expire_all()

    # Reload with fresh relations and push updated Brain to Vapi
    refreshed = await _find_tenant(db, agent_id=tenant_id)
    if not refreshed:
        raise HTTPException(status_code=404, detail="Agent not found after update")
    serialized = _serialize_tenant(refreshed)
    webhook_url = f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague"
    assistant_dto = build_vapi_assistant_dto(serialized, webhook_url)
    vapi_synced = await update_vapi_assistant(
        serialized["vapiAssistantId"], assistant_dto
    )
    if agent_active_changed and refreshed.vapi_phone_number_id:
        await set_vapi_phone_number_route(
            refreshed.vapi_phone_number_id,
            assistant_id=(refreshed.vapi_assistant_id if refreshed.agent_active else None),
            server_url=_get_webhook_url(),
        )

    return {"tenant": serialized, "vapiSynced": vapi_synced}


@router.post("/agents/{agent_id}/publish")
async def publish_agent_to_vapi(
    agent_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    """Recompiles prompt, operating hours, DTMF routing, and services, and publishes directly to Vapi."""
    tenant = await _require_tenant_access(db, agent_id, user)

    require_voice()
    if not _is_admin(user):
        tenant.plan_tier = await active_tier(db, tenant.user_id)
        if not is_llm_model_allowed_for_plan(tenant.llm_provider, tenant.llm_model, tenant.plan_tier):
            raise HTTPException(403, "Choose a model included in this subscription")
    serialized = _serialize_tenant(tenant)
    webhook_url = f"{settings.APP_PUBLIC_URL.rstrip('/')}{settings.API_V1_STR}/webhooks/call-colleague"
    assistant_dto = build_vapi_assistant_dto(serialized, webhook_url)
    target_vapi_id = serialized.get("vapiAssistantId") or tenant.id

    if not target_vapi_id or target_vapi_id.startswith("ag_demo_"):
        if settings.VAPI_PRIVATE_API_KEY:
            try:
                created = await create_vapi_assistant(assistant_dto)
                tenant.vapi_assistant_id = created["id"]
                target_vapi_id = created["id"]
                await db.commit()
                vapi_synced = True
            except Exception as exc:
                logger.warning("Vapi assistant creation failed for tenant %s: %s", tenant.id, exc)
                raise HTTPException(
                    status_code=502,
                    detail="Voice provider rejected the assistant configuration. Please try again.",
                ) from exc
        else:
            return {
                "published": True,
                "assistantId": target_vapi_id,
                "businessName": tenant.business_name,
                "timestamp": datetime.utcnow().isoformat(),
                "mode": "demo_sandbox",
                "message": f"Demo agent {tenant.business_name} recompiled and saved locally (VAPI_PRIVATE_API_KEY is not configured).",
            }
    else:
        vapi_synced = await update_vapi_assistant(target_vapi_id, assistant_dto)

    if not vapi_synced:
        logger.warning("Vapi assistant update rejected for tenant %s", tenant.id)
        raise HTTPException(
            status_code=502,
            detail="Voice provider rejected the assistant update. Please try again later.",
        )

    return {
        "published": True,
        "assistantId": target_vapi_id,
        "businessName": tenant.business_name,
        "timestamp": datetime.utcnow().isoformat(),
        "mode": "vapi_live",
        "message": f"Published {tenant.business_name} to Vapi successfully ({target_vapi_id}). Live calls are now using this published version.",
    }


@router.delete("/agents/{agent_id}")
async def delete_agent(
    agent_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    tenant = await _require_tenant_access(db, agent_id, user)

    if tenant.twilio_phone_sid:
        if not await twilio_telephony.release_twilio_number(tenant.twilio_phone_sid):
            raise HTTPException(502, "Could not release the phone number")

    if tenant.vapi_assistant_id:
        await delete_vapi_assistant(tenant.vapi_assistant_id)

    # Retain billing facts independently of the deleted agent and its customer data.
    calls = await db.scalars(select(CcCallLog).where(CcCallLog.tenant_id == tenant.id))
    for call in calls:
        db.add(CcArchivedUsage(owner=tenant.user_id, agent_id=tenant.id, minutes=-_compute_call_billed_minutes(call),
                               created_at=call.created_at))
    packs = await db.scalars(select(CcMinuteRecharge).where(CcMinuteRecharge.tenant_id == tenant.id))
    for pack in packs:
        db.add(CcArchivedUsage(owner=tenant.user_id, agent_id=tenant.id, minutes=pack.minutes,
                               created_at=pack.created_at, expires_at=pack.expires_at))
    await db.execute(delete(CcProvisionOperation).where(CcProvisionOperation.assistant_id == tenant.id))
    await db.delete(tenant)
    await db.commit()
    return {"deleted": True, "agentId": agent_id}


@router.get("/call-colleague/subscriptions")
@router.get("/admin/call-colleague/subscriptions")
async def list_call_colleague_subscriptions(
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(require_admin_reader),
):
    """Lists Call Colleague user subscriptions and saved onboarding drafts for admins."""
    subs = (
        await db.execute(
            select(UserServiceSubscription)
            .where(UserServiceSubscription.service_type == "call_colleague")
            .order_by(UserServiceSubscription.created_at.desc())
        )
    ).scalars().all()

    user_ids = [s.user_id for s in subs]
    users_by_id: dict[str, User] = {}
    drafts_by_user: dict[str, CallColleagueOnboardingDraft] = {}
    if user_ids:
        users_res = await db.execute(select(User).where(User.id.in_(user_ids)))
        for u in users_res.scalars().all():
            users_by_id[u.id] = u
        drafts_res = await db.execute(
            select(CallColleagueOnboardingDraft).where(
                CallColleagueOnboardingDraft.user_id.in_(user_ids)
            )
        )
        for d in drafts_res.scalars().all():
            drafts_by_user[d.user_id] = d

    rows = []
    for sub in subs:
        owner = users_by_id.get(sub.user_id)
        draft = drafts_by_user.get(sub.user_id)
        cfg = (draft.configuration if draft and isinstance(draft.configuration, dict) else {})
        rows.append(
            {
                "id": sub.id,
                "userId": sub.user_id,
                "fullName": owner.full_name if owner else "Unknown User",
                "email": owner.email if owner else "",
                "plan": sub.plan,
                "status": sub.status,
                "hasDraft": draft is not None,
                "draftBusinessName": cfg.get("businessName") or "",
                "draftUpdatedAt": draft.updated_at.isoformat() if draft and draft.updated_at else "",
                "createdAt": sub.created_at.isoformat() if sub.created_at else "",
            }
        )
    return {"subscriptions": rows}


class SubscriptionStatusUpdate(BaseModel):
    status: Literal["active", "pending_billing"]
    plan: Optional[Literal["starter", "pro", "enterprise"]] = None


@router.patch("/call-colleague/subscriptions/{user_id}")
@router.patch("/admin/call-colleague/subscriptions/{user_id}")
async def update_call_colleague_subscription(
    user_id: str,
    body: SubscriptionStatusUpdate,
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    """Activates or pauses a user's Call Colleague subscription so Step 6 provisioning can run."""
    target_user = await db.get(User, user_id)
    if target_user is None:
        raise HTTPException(status_code=404, detail="User not found")

    sub = await db.scalar(
        select(UserServiceSubscription).where(
            UserServiceSubscription.user_id == user_id,
            UserServiceSubscription.service_type == "call_colleague",
        )
    )
    if sub is None:
        sub = UserServiceSubscription(
            user_id=user_id,
            service_type="call_colleague",
            plan=body.plan or "pro",
            status=body.status,
        )
        db.add(sub)
    else:
        if body.plan is not None:
            sub.plan = body.plan
        sub.status = body.status

    await db.commit()
    await db.refresh(sub)

    auto_provisioned: Optional[dict[str, Any]] = None
    if body.status == "active":
        auto_provisioned = await auto_provision_user_draft(db, target_user)

    return {
        "subscription": {
            "id": sub.id,
            "userId": sub.user_id,
            "serviceType": sub.service_type,
            "plan": sub.plan,
            "status": sub.status,
            "createdAt": sub.created_at.isoformat() if sub.created_at else "",
        },
        "autoProvisioned": auto_provisioned,
    }
