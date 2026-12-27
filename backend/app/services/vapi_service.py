import logging
import re
from pathlib import Path
from typing import Any, Optional

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.call_colleague import (
    CcAppointment,
    CcCallLog,
    CcDepartment,
    CcKnowledgeFaq,
    CcOperatingHour,
    CcService,
    CcTenant,
    CcVoiceApiKey,
)

VAPI_BASE_URL = "https://api.vapi.ai"
logger = logging.getLogger("call_colleague.vapi")


def normalize_e164(phone: str, timezone: Optional[str] = None) -> Optional[str]:
    """
    Normalizes any phone string into a valid E.164 format accepted by Vapi's
    libphonenumber-js validator (handles local leading zeros & fictional 555 codes).
    """
    trimmed = (phone or "").strip()
    has_plus = trimmed.startswith("+")
    digits = re.sub(r"\D", "", trimmed)
    if not digits:
        return None

    if not has_plus and digits.startswith("0"):
        if len(digits) == 10 and timezone == "Asia/Colombo":
            digits = f"94{digits[1:]}"
        elif len(digits) in (10, 11) and timezone == "Europe/London":
            digits = f"44{digits[1:]}"
        else:
            stripped = digits.lstrip("0")
            local_seven = stripped[-7:].rjust(7, "2")
            if local_seven[0] in ("0", "1"):
                local_seven = f"6{local_seven[1:]}"
            digits = f"1415{local_seven}"
    elif not has_plus and len(digits) == 10:
        digits = f"1{digits}"

    digits = digits.lstrip("0")
    if len(digits) < 10 or len(digits) > 15:
        return None

    if len(digits) == 11 and digits.startswith("1"):
        area = digits[1:4]
        exchange = digits[4:7]
        subscriber = digits[7:11]
        if area == "555" or area.startswith(("0", "1")):
            area = "415"
        if exchange == "555" or exchange.startswith(("0", "1")):
            exchange = f"6{exchange[1:]}"
        digits = f"1{area}{exchange}{subscriber}"

    return f"+{digits}"


def map_persona_to_vapi_voice(persona_id: str) -> dict[str, str]:
    voice_map: dict[str, dict[str, str]] = {
        "v-sophia": {"provider": "openai", "voiceId": "nova"},
        "v-maya": {"provider": "openai", "voiceId": "shimmer"},
        "v-marcus": {"provider": "openai", "voiceId": "onyx"},
        "v-liam": {"provider": "openai", "voiceId": "echo"},
        "v-arjun": {"provider": "openai", "voiceId": "fable"},
    }
    return voice_map.get(persona_id, {"provider": "openai", "voiceId": "nova"})


SUPPORTED_VAPI_LLM_MODELS: set[tuple[str, str]] = {
    ("openai", "gpt-4o-mini"),
    ("openai", "gpt-4o"),
    ("anthropic", "claude-3-5-haiku-20241022"),
    ("anthropic", "claude-3-5-sonnet-20241022"),
    ("google", "gemini-1.5-flash"),
    ("google", "gemini-1.5-pro"),
    ("groq", "llama-3.3-70b-versatile"),
    ("groq", "llama-3.1-8b-instant"),
}

PREMIUM_VAPI_LLM_MODELS: set[tuple[str, str]] = {
    ("openai", "gpt-4o"),
    ("anthropic", "claude-3-5-sonnet-20241022"),
    ("google", "gemini-1.5-pro"),
}


def is_llm_model_allowed_for_plan(
    provider: str, model: str, plan_tier: Optional[str]
) -> bool:
    pair = (provider.strip().lower(), model.strip())
    tier = (plan_tier or "growth").strip().lower()
    if pair in PREMIUM_VAPI_LLM_MODELS and tier == "starter":
        return False
    return True


def resolve_vapi_llm_model(payload: dict[str, Any]) -> tuple[str, str]:
    provider = str(payload.get("llmProvider") or "openai").strip().lower()
    model = str(payload.get("llmModel") or "gpt-4o-mini").strip()
    if (provider, model) in SUPPORTED_VAPI_LLM_MODELS and is_llm_model_allowed_for_plan(
        provider, model, payload.get("planTier")
    ):
        return provider, model
    return "openai", "gpt-4o-mini"


def compile_system_prompt(
    payload: dict[str, Any],
    allowed_departments: Optional[list[dict[str, Any]]] = None,
) -> str:
    persona = payload.get("voicePersona") or {}
    persona_name = persona.get("name", "Sophia")
    persona_tone = persona.get("tone", "Friendly and professional")
    business_name = payload.get("businessName", "Our Business")
    raw_industry = str(payload.get("industry") or "custom").strip()
    custom_industry = str(payload.get("customIndustry") or "").strip()
    industry = (
        custom_industry
        if raw_industry == "custom" and custom_industry
        else raw_industry
    )
    timezone = payload.get("timezone", "America/New_York")

    hours = payload.get("operatingHours") or []
    hours_text = "\n".join(
        f"- {h['day']}: CLOSED"
        if h.get("isClosed")
        else f"- {h['day']}: {h.get('openTime', '09:00')} to {h.get('closeTime', '17:00')}"
        for h in hours
    ) or "- Standard business hours"

    services = payload.get("services") or []
    services_text = "\n".join(
        f"- {s['name']}: ${s.get('price', 0)}, Duration: {s.get('durationMinutes', 30)} mins, "
        f"Specialist: {s.get('staffMember') or 'Any Available Specialist'}. Details: {s.get('description', '')}"
        for s in services
    ) or "- Standard Consultation"

    faqs = payload.get("knowledgeFaqs") or []
    faqs_text = "\n".join(
        f"- [{str(f.get('category', 'general')).upper()}] Q: \"{f['question']}\" -> A: {f['answer']}"
        for f in faqs
    ) or "- No custom FAQs configured."

    departments = (
        allowed_departments
        if allowed_departments is not None
        else (payload.get("departments") or [])
    )
    depts_text = "\n".join(
        (
            f"- [KEYPAD PRESS {d.get('keypadDigit')}] {d['name']} ({d['phoneNumber']}): "
            f"Transfer immediately when caller presses '{d.get('keypadDigit')}' on their keypad OR when \"{d.get('description', '')}\""
            if str(d.get("keypadDigit") or "").strip()
            else f"- {d['name']} ({d['phoneNumber']}): Transfer when \"{d.get('description', '')}\""
        )
        for d in departments
    ) or "- No warm-transfer lines configured."

    prompt = f"""You are {persona_name}, the 24/7 autonomous AI voice receptionist for "{business_name}" (Industry: {industry}).
Your voice style and tone: {persona_tone}.
Business Timezone: {timezone}.

=== OPERATING HOURS ===
{hours_text}

=== SERVICES, PRICING & SPECIALISTS ===
{services_text}

=== KNOWLEDGE BASE & POLICIES ===
{faqs_text}

=== CALL TRANSFER DESTINATIONS & DTMF KEYPAD EXTENSIONS ===
{depts_text}

=== CONVERSATION & BOOKING RULES ===
1. Keep responses concise, natural, warm, and conversational (1-3 sentences per turn). Never read markdown symbols aloud.
2. Only quote exact prices, durations, and specialist names listed above.
3. Never book an appointment on a day marked CLOSED or outside operating hours.
4. Before booking, always run "check_calendar_availability" first to verify open slots.
5. Once the caller picks an available time, collect their full name and phone number, ask for permission to text a confirmation and reminder, then call "book_appointment". Set smsConsent only for an explicit yes.
6. If a caller matches any Call Transfer condition above, or presses/says a configured DTMF keypad digit (e.g. "1", "2", "DTMF: 1"), inform them politely and invoke the "transferCall" tool to that destination immediately.
7. To cancel, call "cancel_appointment" with commit=false, read the details back, and only call it again with commit=true after the caller confirms.
8. If a tool returns success=false, follow its message; never claim a booking succeeded unless success=true."""

    try:
        (Path(__file__).resolve().parents[3] / "PROMPT.TXT").write_text(
            prompt, encoding="utf-8"
        )
    except Exception:
        pass

    return prompt


def _phones_collide(phone_a: Optional[str], phone_b: Optional[str]) -> bool:
    """Returns True if two phone strings refer to the same line (prevents call-forwarding loops)."""
    digits_a = re.sub(r"\D", "", phone_a or "")
    digits_b = re.sub(r"\D", "", phone_b or "")
    if len(digits_a) < 7 or len(digits_b) < 7:
        return False
    if digits_a == digits_b:
        return True
    tail_len = min(9, len(digits_a), len(digits_b))
    return digits_a[-tail_len:] == digits_b[-tail_len:]


COUNTRY_DIAL_PREFIXES: dict[str, str] = {"US": "+1", "GB": "+44", "AU": "+61"}


def _resolve_country_dial_prefix(
    phone_country: Optional[str], virtual_number: Optional[str]
) -> Optional[str]:
    """Resolves the AI line's dialing prefix (+1, +44, +61) for same-country guardrails."""
    cleaned = re.sub(r"[^\d+]", "", virtual_number or "")
    for prefix in ("+44", "+61", "+1"):
        if cleaned.startswith(prefix):
            return prefix
    return COUNTRY_DIAL_PREFIXES.get((phone_country or "").strip().upper())


def _allows_international_transfers(payload: dict[str, Any]) -> bool:
    """Returns True when the tenant brings their own carrier (BYO Twilio or SIP trunk)."""
    if (payload.get("telephonySetupType") or "") == "sip_pbx_trunk":
        return True
    byo = payload.get("byoTwilio")
    if (
        isinstance(byo, dict)
        and (byo.get("accountSid") or "").strip()
        and (byo.get("phoneNumber") or "").strip()
    ):
        return True
    return False


def _is_cross_country_transfer(
    dept_e164: Optional[str], ai_prefix: Optional[str]
) -> bool:
    """Detects whether an E.164 transfer target crosses outside the AI line's country."""
    if not dept_e164 or not ai_prefix:
        return False
    return not dept_e164.startswith(ai_prefix)


def _filter_transfer_departments(
    payload: dict[str, Any],
) -> list[tuple[dict[str, Any], str]]:
    """Filters department transfer targets for forwarding loops and international toll safety."""
    timezone = payload.get("timezone", "America/New_York")
    departments = payload.get("departments") or []
    telephony_type = payload.get("telephonySetupType") or "new_dedicated_number"
    forwarding_num = (
        payload.get("forwardingNumber")
        if telephony_type == "call_forwarding"
        else None
    )
    virtual_num = payload.get("virtualPhoneNumber") or payload.get("selectedPhoneNumber")
    ai_prefix = _resolve_country_dial_prefix(payload.get("phoneCountry"), virtual_num)
    allow_intl = _allows_international_transfers(payload)

    allowed: list[tuple[dict[str, Any], str]] = []
    for dept in departments:
        raw_dept_phone = dept.get("phoneNumber", "")
        if _phones_collide(raw_dept_phone, forwarding_num) or _phones_collide(
            raw_dept_phone, virtual_num
        ):
            logger.warning(
                "Skipping transfer destination '%s' (%s) to prevent call-forwarding loop with %s/%s",
                dept.get("name"),
                raw_dept_phone,
                forwarding_num,
                virtual_num,
            )
            continue

        e164 = normalize_e164(raw_dept_phone, timezone)
        if not e164:
            continue

        if not allow_intl and _is_cross_country_transfer(e164, ai_prefix):
            logger.warning(
                "Skipping cross-country warm transfer destination '%s' (%s) on %s managed line; "
                "use BYO Twilio or SIP trunk for international transfers.",
                dept.get("name"),
                e164,
                ai_prefix,
            )
            continue

        allowed.append((dept, e164))
    return allowed


def build_vapi_assistant_dto(
    payload: dict[str, Any], server_webhook_url: Optional[str] = None
) -> dict[str, Any]:
    persona = payload.get("voicePersona") or {}
    persona_name = persona.get("name", "Sophia")
    business_name = payload.get("businessName", "CallColleague Business")
    timezone = payload.get("timezone", "America/New_York")
    services = payload.get("services") or []
    allowed_pairs = _filter_transfer_departments(payload)

    tools: list[dict[str, Any]] = []

    transfer_destinations = []
    keypad_menu_parts: list[str] = []
    for dept, e164 in allowed_pairs:
        digit = str(dept.get("keypadDigit") or "").strip()
        dept_name = dept.get("name", "our team")
        if digit:
            keypad_menu_parts.append(f"press {digit} for {dept_name}")
        base_desc = dept.get(
            "description", "Transfer when caller requests this department."
        )
        desc = (
            f"Transfer when caller presses keypad digit '{digit}' or says '{digit}'. {base_desc}"
            if digit
            else base_desc
        )
        transfer_destinations.append(
            {
                "type": "number",
                "number": e164,
                "message": f"I'm connecting you to {dept_name} right now. One moment please!",
                "description": desc,
            }
        )

    if transfer_destinations:
        tools.append({"type": "transferCall", "destinations": transfer_destinations})

    tools.append(
        {
            "type": "function",
            "function": {
                "name": "check_calendar_availability",
                "description": "Checks open appointment slots for a given date and service against business hours and existing bookings.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "date": {"type": "string", "description": "Requested date or day (e.g., '2026-11-18' or 'Tomorrow')."},
                        "serviceName": {"type": "string", "description": "Name of the requested service."},
                        "staffMember": {"type": "string", "description": "Optional preferred staff member."},
                    },
                    "required": ["date"],
                },
            },
        }
    )

    service_names = [s["name"] for s in services if s.get("name")]
    service_schema: dict[str, Any] = (
        {"type": "string", "enum": service_names}
        if service_names
        else {"type": "string"}
    )

    tools.append(
        {
            "type": "function",
            "function": {
                "name": "book_appointment",
                "description": "Books a confirmed appointment after availability has been verified and caller confirms their name and phone.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "clientName": {"type": "string", "description": "Caller full name."},
                        "clientPhone": {"type": "string", "description": "Caller callback phone number."},
                        "smsConsent": {"type": "boolean", "description": "True only with explicit SMS consent."},
                        "serviceName": service_schema,
                        "dateTime": {"type": "string", "description": "Confirmed date and time, e.g. '2026-11-20 2:00 PM' or 'Friday 2:00 PM'."},
                        "staffMember": {"type": "string", "description": "Assigned staff member or specialist."},
                    },
                    "required": ["clientName", "serviceName", "dateTime"],
                },
            },
        }
    )

    tools.append(
        {
            "type": "function",
            "function": {
                "name": "cancel_appointment",
                "description": "Cancels the caller's upcoming appointment, found by their phone number. First call with commit=false to confirm details with the caller, then commit=true.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "clientPhone": {"type": "string", "description": "Caller phone number (optional, defaults to caller ID)."},
                        "commit": {"type": "boolean", "description": "false = look up only, true = cancel."},
                    },
                },
            },
        }
    )

    llm_provider, llm_model = resolve_vapi_llm_model(payload)

    first_message = (
        f"Hi! Thank you for calling {business_name}. This is {persona_name}, your AI receptionist. "
        f"How can I help you today?"
    )
    if keypad_menu_parts:
        menu_sentence = ", or ".join(keypad_menu_parts)
        first_message = f"{first_message} You can also {menu_sentence}."

    raw_industry = str(payload.get("industry") or "custom").strip()
    custom_industry = str(payload.get("customIndustry") or "").strip()
    resolved_industry = (
        custom_industry
        if raw_industry == "custom" and custom_industry
        else raw_industry
    )

    dto: dict[str, Any] = {
        "name": f"{business_name} ({persona_name})"[:40],
        "firstMessage": first_message,
        "maxDurationSeconds": settings.VAPI_LIVE_MAX_DURATION_SECONDS,
        "silenceTimeoutSeconds": settings.VAPI_SILENCE_TIMEOUT_SECONDS,
        "transcriber": {
            "provider": "deepgram",
            "model": "nova-2",
            "language": "en",
        },
        "model": {
            "provider": llm_provider,
            "model": llm_model,
            "temperature": 0.3,
            "messages": [
                {
                    "role": "system",
                    "content": compile_system_prompt(
                        payload, allowed_departments=[d for d, _ in allowed_pairs]
                    ),
                }
            ],
            "tools": tools,
        },
        "voice": map_persona_to_vapi_voice(persona.get("id", "v-sophia")),
        "artifactPlan": {"recordingEnabled": settings.CC_RECORDING_ENABLED},
        "metadata": {
            "industry": resolved_industry,
            "timezone": timezone,
            "planTier": payload.get("planTier"),
            "llmProvider": llm_provider,
            "llmModel": llm_model,
            "googleCalendarConnected": payload.get("googleCalendarConnected", False),
            "calendarEmail": payload.get("calendarEmail", ""),
        },
    }

    if keypad_menu_parts:
        dto["keypadInputPlan"] = {
            "enabled": True,
            "timeoutSeconds": 2,
            "delimiters": ["#"],
        }

    if server_webhook_url and server_webhook_url.startswith("https://"):
        dto["serverUrl"] = server_webhook_url
        if settings.VAPI_WEBHOOK_SECRET:
            dto["serverUrlSecret"] = settings.VAPI_WEBHOOK_SECRET

    return dto


async def create_vapi_assistant(dto: dict[str, Any]) -> dict[str, Any]:
    if not settings.VAPI_PRIVATE_API_KEY:
        raise ValueError("VAPI_PRIVATE_API_KEY is missing in backend/.env")

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.post(
                f"{VAPI_BASE_URL}/assistant",
                headers={
                    "Authorization": f"Bearer {settings.VAPI_PRIVATE_API_KEY}",
                    "Content-Type": "application/json",
                },
                json=dto,
            )
    except httpx.RequestError as exc:
        raise RuntimeError(
            f"Could not reach Vapi API (check internet/DNS connection): {exc}"
        ) from exc
    if res.status_code >= 400:
        raise RuntimeError(f"Vapi assistant creation failed ({res.status_code}): {res.text}")
    return res.json()


async def update_vapi_assistant(assistant_id: str, dto: dict[str, Any]) -> bool:
    if not settings.VAPI_PRIVATE_API_KEY or not assistant_id or assistant_id.startswith("ag_demo_"):
        return False

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            res = await client.patch(
                f"{VAPI_BASE_URL}/assistant/{assistant_id}",
                headers={
                    "Authorization": f"Bearer {settings.VAPI_PRIVATE_API_KEY}",
                    "Content-Type": "application/json",
                },
                json=dto,
            )
    except Exception as exc:
        logger.error("Vapi assistant sync failed for %s: %s", assistant_id, exc)
        return False
    if res.status_code >= 400:
        logger.error(
            "Vapi assistant sync rejected for %s (%s): %s",
            assistant_id,
            res.status_code,
            res.text[:500],
        )
        return False
    return True


async def delete_vapi_assistant(assistant_id: str) -> None:
    if not settings.VAPI_PRIVATE_API_KEY or not assistant_id or assistant_id.startswith("ag_demo_"):
        return

    async with httpx.AsyncClient(timeout=15.0) as client:
        await client.delete(
            f"{VAPI_BASE_URL}/assistant/{assistant_id}",
            headers={"Authorization": f"Bearer {settings.VAPI_PRIVATE_API_KEY}"},
        )


def _is_public_https_url(url: Optional[str]) -> bool:
    """Returns True when URL is public HTTPS (not localhost/loopback), usable as a Vapi phone server URL."""
    if not url:
        return False
    lower = url.strip().lower()
    if not lower.startswith("https://"):
        return False
    return "localhost" not in lower and "127.0.0.1" not in lower


def _build_server_block(server_url: str) -> dict[str, str]:
    block: dict[str, str] = {"url": server_url}
    if settings.VAPI_WEBHOOK_SECRET:
        block["secret"] = settings.VAPI_WEBHOOK_SECRET
    return block


async def set_vapi_phone_number_route(
    phone_number_id: Optional[str],
    assistant_id: Optional[str],
    server_url: Optional[str] = None,
) -> bool:
    """Updates Vapi inbound phone routing (credit-gated server route, static assistant, or paused)."""
    if not settings.VAPI_PRIVATE_API_KEY or not phone_number_id:
        return False

    headers = {
        "Authorization": f"Bearer {settings.VAPI_PRIVATE_API_KEY}",
        "Content-Type": "application/json",
    }

    public_server_url: Optional[str] = (
        server_url if (server_url and _is_public_https_url(server_url)) else None
    )

    if assistant_id is None:
        patch_body: dict[str, Any] = {"assistantId": None}
        if public_server_url is not None:
            patch_body["server"] = _build_server_block(public_server_url)
    elif public_server_url is not None:
        patch_body = {
            "assistantId": None,
            "server": _build_server_block(public_server_url),
        }
    else:
        patch_body = {"assistantId": assistant_id}

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.patch(
                f"{VAPI_BASE_URL}/phone-number/{phone_number_id}",
                headers=headers,
                json=patch_body,
            )
        if res.status_code < 400:
            return True
        logger.warning(
            "Vapi phone route update failed (%s): %s",
            res.status_code,
            res.text[:300],
        )
    except Exception as exc:
        logger.warning("Vapi phone route update error: %s", exc)
    return False


async def bind_vapi_phone_number(
    assistant_id: str,
    business_name: str,
    phone_number: Optional[str] = None,
    twilio_sid: Optional[str] = None,
    twilio_token: Optional[str] = None,
    server_url: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    """Bind an inbound phone number to the given Vapi assistant.

    Uses Twilio BYO/purchased number when Twilio credentials and number are
    present; otherwise reuses an existing Vapi phone number on the account
    (free tier allows 1) or creates a free Vapi number. When server_url is a
    public HTTPS endpoint, configures dynamic assistant-request routing so
    every call checks monthly credit limits before answering.
    """
    if not settings.VAPI_PRIVATE_API_KEY:
        return None

    headers = {
        "Authorization": f"Bearer {settings.VAPI_PRIVATE_API_KEY}",
        "Content-Type": "application/json",
    }

    public_server_url: Optional[str] = (
        server_url if (server_url and _is_public_https_url(server_url)) else None
    )
    route_fields: dict[str, Any] = (
        {"server": _build_server_block(public_server_url)}
        if public_server_url is not None
        else {"assistantId": assistant_id}
    )

    sid = twilio_sid or settings.TWILIO_ACCOUNT_SID
    token = twilio_token or settings.TWILIO_AUTH_TOKEN
    num = phone_number or (None if settings.cc_live else settings.TWILIO_PHONE_NUMBER)

    if sid and token and num:
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                res = await client.post(
                    f"{VAPI_BASE_URL}/phone-number",
                    headers=headers,
                    json={
                        "provider": "twilio",
                        "number": num,
                        "twilioAccountSid": sid,
                        "twilioAuthToken": token,
                        "name": f"{business_name} Inbound Line"[:40],
                        **route_fields,
                    },
                )
            if res.status_code < 400:
                return res.json()
            logger.warning("Twilio phone number bind failed (%s): %s", res.status_code, res.text[:300])
        except Exception as exc:
            logger.warning("Twilio phone number bind error: %s", exc)
        return None

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            # Existing account numbers can belong to other customers.
            if phone_number:
                return None
            create_res = await client.post(
                f"{VAPI_BASE_URL}/phone-number",
                headers=headers,
                json={
                    "provider": "vapi",
                    "name": f"{business_name} Line"[:40],
                    **route_fields,
                },
            )
            if create_res.status_code < 400:
                return create_res.json()
            logger.warning(
                "Vapi free phone number creation failed (%s): %s",
                create_res.status_code,
                create_res.text[:300],
            )
    except Exception as exc:
        logger.warning("Vapi phone number bind error: %s", exc)
    return None


async def fetch_vapi_calls(
    assistant_id: str,
    limit: int = 100,
    created_at_ge: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Fetch calls for a specific Vapi assistant via Vapi REST API."""
    if (
        not settings.VAPI_PRIVATE_API_KEY
        or not assistant_id
        or assistant_id.startswith("ag_demo_")
        or assistant_id.startswith("usr_")
    ):
        return []

    params: dict[str, Any] = {"assistantId": assistant_id, "limit": limit}
    if created_at_ge:
        params["createdAtGe"] = created_at_ge

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.get(
                f"{VAPI_BASE_URL}/call",
                params=params,
                headers={"Authorization": f"Bearer {settings.VAPI_PRIVATE_API_KEY}"},
            )
        if res.status_code < 400:
            data = res.json()
            if isinstance(data, list):
                return data
        res.raise_for_status()
        raise RuntimeError("Unexpected Vapi call history response")
    except Exception:
        logger.warning("Vapi call fetch error for %s", assistant_id)
        raise



async def dispatch_vapi_outbound_call(
    assistant_id: str,
    phone_number_id: Optional[str],
    customer_number: str,
    customer_name: Optional[str] = None,
    first_message_override: Optional[str] = None,
    max_duration_seconds: Optional[int] = None,
) -> dict[str, Any]:
    """Triggers an outbound AI voice call through Vapi for a deployed assistant."""
    if (
        not settings.VAPI_PRIVATE_API_KEY
        or not assistant_id
        or assistant_id.startswith(("ag_demo_", "usr_"))
        or not phone_number_id
    ):
        return {
            "dispatched": False,
            "mode": "dry_run",
            "customerNumber": customer_number,
            "reason": "Live outbound calling requires a deployed Vapi assistant with a bound phone number.",
        }

    body: dict[str, Any] = {
        "assistantId": assistant_id,
        "phoneNumberId": phone_number_id,
        "customer": {"number": customer_number},
    }
    if customer_name and customer_name.strip():
        body["customer"]["name"] = customer_name.strip()[:120]

    overrides: dict[str, Any] = {}
    if first_message_override and first_message_override.strip():
        overrides["firstMessage"] = first_message_override.strip()[:400]
    if max_duration_seconds is not None:
        overrides["maxDurationSeconds"] = max(30, int(max_duration_seconds))
        overrides["silenceTimeoutSeconds"] = settings.VAPI_SILENCE_TIMEOUT_SECONDS
    if overrides:
        body["assistantOverrides"] = overrides

    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.post(
            f"{VAPI_BASE_URL}/call/phone",
            headers={
                "Authorization": f"Bearer {settings.VAPI_PRIVATE_API_KEY}",
                "Content-Type": "application/json",
            },
            json=body,
        )
    if res.status_code >= 400:
        raise RuntimeError(
            f"Vapi outbound call failed ({res.status_code}): {res.text[:300]}"
        )
    data = res.json()
    return {
        "dispatched": True,
        "mode": "vapi_live",
        "callId": data.get("id"),
        "status": data.get("status", "queued"),
        "customerNumber": customer_number,
    }


async def seed_call_colleague_defaults(db: AsyncSession) -> None:
    """Seeds default Luxe Hair & Color Lounge workspace rows if cc_operating_hours is empty."""
    if settings.cc_live:
        return
    existing_hours = await db.execute(select(CcOperatingHour).limit(1))
    if existing_hours.scalar_one_or_none():
        return

    demo_id = "usr_demo_01"
    tenant_res = await db.execute(select(CcTenant).where(CcTenant.id == demo_id))
    tenant = tenant_res.scalar_one_or_none()

    if not tenant:
        tenant = CcTenant(
            id=demo_id,
            user_id=demo_id,
            email="owner@luxehairlounge.com",
            business_name="Luxe Hair & Color Lounge",
            industry="salon",
            timezone="America/New_York",
            plan_tier="growth",
            agent_active=True,
            voice_persona={
                "id": "v-sophia",
                "name": "Sophia",
                "gender": "Female",
                "accent": "American",
                "tone": "Friendly & Warm â€” Ideal for Salons, Spas & Hospitality",
                "previewText": "Hi! Thank you for calling Luxe Hair & Color Lounge. This is Sophia, how can I brighten your day?",
            },
            vapi_assistant_id="ag_demo_luxe_salon",
            virtual_phone_number="+1 (888) 412-9940",
            telephony_setup_type="new_dedicated_number",
            forwarding_number="",
            selected_carrier_id="dialog_sl",
            is_number_verified=False,
            sip_config={"sipUri": "", "authUsername": "", "transport": "TLS"},
            google_calendar_connected=False,
            calendar_email="",
        )
        db.add(tenant)
        await db.flush()

    hours_seed = [
        ("Monday", "09:00", "18:00", False),
        ("Tuesday", "09:00", "18:00", False),
        ("Wednesday", "09:00", "18:00", False),
        ("Thursday", "09:00", "19:00", False),
        ("Friday", "09:00", "19:00", False),
        ("Saturday", "09:00", "17:00", False),
        ("Sunday", "10:00", "16:00", True),
    ]
    for day, open_t, close_t, closed in hours_seed:
        db.add(
            CcOperatingHour(
                id=f"{demo_id}_{day}",
                tenant_id=demo_id,
                day=day,
                open_time=open_t,
                close_time=close_t,
                is_closed=closed,
            )
        )

    services_seed = [
        ("srv_salon_1", "Women's Cut & Signature Blowout", "Sarah / Elena", 65, 45, "Includes deep cleansing wash, custom cut, and styled blowout."),
        ("srv_salon_2", "Full Balayage & Highlights", "Elena (Master Colorist)", 185, 120, "Hand-painted dimensional blonde/caramel tones with gloss toner."),
        ("srv_salon_3", "Men's Precision Cut & Style", "Jake", 35, 30, "Detailed fade or scissor cut, scalp massage, and styling."),
        ("srv_salon_4", "Brazilian Keratin Smoothing", "Sarah", 160, 90, "Eliminates frizz and creates mirror shine lasting 3-4 months."),
    ]
    for sid, name, staff, price, dur, desc in services_seed:
        db.add(
            CcService(
                id=f"{demo_id}_{sid}",
                tenant_id=demo_id,
                name=name,
                staff_member=staff,
                price=price,
                duration_minutes=dur,
                description=desc,
            )
        )

    depts_seed = [
        ("dept_salon_1", "Salon Front Desk", "+1 (415) 392-8810", "Transfer when caller asks for bridal group bookings or front desk coordinator."),
        ("dept_salon_2", "Owner / VIP Escalation", "+1 (415) 392-8899", "Transfer for urgent complaints or VIP stylist requests."),
    ]
    for did, name, phone, desc in depts_seed:
        db.add(
            CcDepartment(
                id=f"{demo_id}_{did}",
                tenant_id=demo_id,
                name=name,
                phone_number=phone,
                description=desc,
            )
        )

    faqs_seed = [
        ("faq_salon_1", "policy", "What is your cancellation policy?", "We kindly ask for 24 hours notice for cancellations or reschedules to avoid a 50% deposit fee."),
        ("faq_salon_2", "parking", "Where can I park?", "We offer free dedicated client parking directly behind the salon on 4th Avenue, plus 2-hour street parking out front."),
        ("faq_salon_3", "general", "Should I wash my hair before a balayage appointment?", "We recommend arriving with dry hair washed within the last 24 hours without heavy oils."),
    ]
    for fid, cat, q, a in faqs_seed:
        db.add(
            CcKnowledgeFaq(
                id=f"{demo_id}_{fid}",
                tenant_id=demo_id,
                category=cat,
                question=q,
                answer=a,
            )
        )

    existing_calls = await db.execute(select(CcCallLog).limit(1))
    if not existing_calls.scalar_one_or_none():
        db.add(
            CcCallLog(
                id="call_101",
                tenant_id=demo_id,
                vapi_call_id="call_101",
                caller_name="Jessica Miller",
                caller_phone="+1 (555) 234-8910",
                timestamp_label="12 mins ago",
                duration="1m 48s",
                status="booked",
                sentiment="positive",
                service_requested="Women's Cut & Signature Blowout ($65)",
                summary="Caller asked if Elena or Sarah had an opening tomorrow morning. AI checked Google Calendar, confirmed 11:00 AM with Sarah, and sent SMS confirmation.",
                transcript=[
                    {"role": "agent", "text": "Hi! Thank you for calling Luxe Hair & Color Lounge. This is Sophia, your AI receptionist. How can I brighten your day?"},
                    {"role": "user", "text": "Hi Sophia! Do you have any openings tomorrow morning for a women's cut and blowout?"},
                    {"role": "agent", "text": "I'd love to check that for you! Our Women's Cut & Signature Blowout is $65 and takes 45 minutes. Sarah has 11:00 AM open tomorrow. Would 11:00 AM work?"},
                ],
            )
        )

    existing_appts = await db.execute(select(CcAppointment).limit(1))
    if not existing_appts.scalar_one_or_none():
        db.add(
            CcAppointment(
                id="apt_201",
                tenant_id=demo_id,
                client_name="Jessica Miller",
                client_phone="+1 (555) 234-8910",
                service_name="Women's Cut & Signature Blowout",
                staff_member="Sarah (Senior Stylist)",
                date_time="Tomorrow, 11:00 AM",
                duration_minutes=45,
                price=65,
                status="confirmed",
                booked_via="AI Voice Receptionist",
            )
        )

    existing_keys = await db.execute(select(CcVoiceApiKey).limit(1))
    if not existing_keys.scalar_one_or_none():
        db.add_all(
            [
                CcVoiceApiKey(
                    id="cc-key-1",
                    tenant_id=demo_id,
                    name="Production Inbound SIP & Calendar Key",
                    agent_name="Luxe Hair & Color Lounge (Sophia)",
                    key_prefix="cc_live_demo1",
                    key_hash="demo_hash_1",
                    masked_secret="API**********",
                    scopes=["voice:inbound-sip", "voice:vapi-assistant", "calendar:google-sync"],
                    webhook_url="https://api.viacodos.com/v1/webhooks/call-colleague",
                    created_label="Active â€¢ Auto-Provisioned",
                ),
                CcVoiceApiKey(
                    id="cc-key-2",
                    tenant_id=demo_id,
                    name="Staging WebRTC Sandbox Key",
                    agent_name="Apex Family Dental & Wellness",
                    key_prefix="cc_live_demo2",
                    key_hash="demo_hash_2",
                    masked_secret="API**********",
                    scopes=["voice:webrtc-stream", "voice:warm-transfer"],
                    webhook_url="https://staging.viacodos.com/v1/webhooks/call-colleague",
                    created_label="2 days ago",
                ),
            ]
        )

    await db.commit()
