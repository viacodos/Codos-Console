import type {
  ApiAuthMethod,
  ApiCategory,
  ApiEndpointSpec,
  ApiPricingModel,
  ApiPricingPlan,
  MarketplaceApi,
} from "@/components/api-marketplace/types";

const plans = (price: string, rpm: number, limit: number): ApiPricingPlan[] => [
  {
    id: "pay-per-request",
    name: "Pay-per-Request",
    pricingModel: "pay_per_request",
    priceDisplay: price,
    monthlyRequestLimit: null,
    rateLimitRpm: rpm,
    overageRate: price,
    description: "Scale usage without a monthly commitment.",
  },
  {
    id: "pro-monthly",
    name: "Pro Monthly",
    pricingModel: "monthly_subscription",
    priceDisplay: "$49 / month",
    monthlyRequestLimit: limit,
    featured: true,
    rateLimitRpm: rpm * 2,
    overageRate: price,
    description: "Higher quota and priority support for production workloads.",
  },
  {
    id: "enterprise",
    name: "Enterprise",
    pricingModel: "tiered",
    priceDisplay: "Custom",
    monthlyRequestLimit: null,
    rateLimitRpm: rpm * 10,
    overageRate: "Contract rate",
    description: "Custom limits, security review, and a dedicated support path.",
  },
];

const callColleaguePlans: ApiPricingPlan[] = [
  {
    id: "starter",
    name: "Starter",
    pricingModel: "monthly_subscription",
    priceDisplay: "$99 / month",
    monthlyRequestLimit: null,
    monthlyQuotaLabel: "350 voice min / mo",
    rateLimitRpm: 600,
    overageRate: "$0.30 / min",
    description:
      "350 AI voice minutes/mo ($84/mo billed annually), dedicated AI receptionist, and REST API access.",
  },
  {
    id: "pro",
    name: "Growth / Pro",
    pricingModel: "monthly_subscription",
    priceDisplay: "$199 / month",
    monthlyRequestLimit: null,
    monthlyQuotaLabel: "900 voice min / mo",
    featured: true,
    rateLimitRpm: 1200,
    overageRate: "$0.25 / min",
    description:
      "900 AI voice minutes/mo ($169/mo billed annually), priority telephony routing, calendar sync, and API access.",
  },
  {
    id: "enterprise",
    name: "Pro Enterprise",
    pricingModel: "tiered",
    priceDisplay: "$399 / month",
    monthlyRequestLimit: null,
    monthlyQuotaLabel: "2,000 voice min / mo",
    rateLimitRpm: 3000,
    overageRate: "$0.22 / min",
    description:
      "2,000 AI voice minutes/mo ($339/mo billed annually), multi-line concurrency, SLA, and full API access.",
  },
];

function endpoint(
  id: string,
  method: ApiEndpointSpec["method"],
  path: string,
  summary: string,
  requestBodySchema: Record<string, unknown> | undefined,
  exampleRequest: Record<string, unknown> | undefined,
  exampleResponse: Record<string, unknown>,
  parameters: ApiEndpointSpec["parameters"] = [],
): ApiEndpointSpec {
  return {
    id,
    method,
    path,
    summary,
    parameters,
    requestBodySchema,
    responseSchema: { type: "object", properties: Object.fromEntries(Object.keys(exampleResponse).map((key) => [key, { type: typeof exampleResponse[key] }])) },
    exampleRequest,
    exampleResponse,
    errorCodes: [
      { code: 400, description: "Invalid request parameters or payload." },
      { code: 401, description: "Missing or invalid API credentials." },
      { code: 429, description: "Rate limit exceeded; retry after the indicated interval." },
      { code: 500, description: "Unexpected service error." },
    ],
  };
}

const firstPartyApis: MarketplaceApi[] = [
  {
    id: "via-call-colleague",
    slug: "call-colleague-api",
    name: "Call Colleague Telephony & Agent API",
    tagline: "Dispatch autonomous voice colleagues with live context",
    description: "Create and manage AI voice sessions, dispatch calls, and retrieve transcripts through Via Codos telephony APIs.",
    providerType: "via_codos",
    developerName: "Via Codos",
    developerVerified: true,
    supportContact: "voice-support@viacodos.com",
    category: "Voice & Communications",
    version: "v1.4",
    baseUrl: "https://api.viacodos.com/v1/voice",
    authMethod: "Bearer Token",
    uptimeSla: 99.95,
    avgLatencyMs: 72,
    rateLimitRpm: 600,
    endpoints: [
      endpoint("voice-dispatch", "POST", "/colleague/dispatch", "Start an inbound or outbound AI voice call.", { type: "object", required: ["recipient_phone", "persona"], properties: { recipient_phone: { type: "string" }, persona: { type: "string" }, context: { type: "object" }, record_call: { type: "boolean" } } }, { recipient_phone: "+15550198273", persona: "support_agent", context: { account_id: "acct_01" }, record_call: true }, { status: "connected", session_id: "call_01", edge_latency_ms: 72 }),
      endpoint("voice-session", "GET", "/calls/{session_id}", "Get call state and session metadata.", undefined, undefined, { session_id: "call_01", state: "connected", duration_seconds: 18 }, [{ name: "session_id", location: "path", required: true, description: "Call session identifier.", type: "string" }]),
      endpoint("voice-transcript", "GET", "/calls/{session_id}/transcript", "Retrieve speaker-diarized transcript and action items.", undefined, undefined, { session_id: "call_01", transcript: [], sentiment: "positive" }, [{ name: "session_id", location: "path", required: true, description: "Call session identifier.", type: "string" }]),
    ],
    pricingPlans: callColleaguePlans,
    status: "Published",
  },
  {
    id: "via-skybeak-rag",
    slug: "skybeak-rag-inference-api",
    name: "SkyBeak RAG & Inference API",
    tagline: "Grounded enterprise inference with retrieval context",
    description: "Invoke configured SkyBeak models with optional indexed documents and database context using Via Codos inference endpoints.",
    providerType: "via_codos",
    developerName: "Via Codos",
    developerVerified: true,
    supportContact: "skybeak@viacodos.com",
    category: "AI & NLP",
    version: "v1.2",
    baseUrl: "https://api.viacodos.com/v1/skybeak",
    authMethod: "Bearer Token",
    uptimeSla: 99.9,
    avgLatencyMs: 420,
    rateLimitRpm: 1200,
    endpoints: [
      endpoint("skybeak-chat", "POST", "/models/{model_id}/chat", "Run a model completion with optional RAG context.", { type: "object", required: ["message"], properties: { message: { type: "string" }, use_rag: { type: "boolean" }, temperature: { type: "number" } } }, { message: "Summarize the current refund policy.", use_rag: true, temperature: 0.4 }, { reply: "The refund policy allows...", sources_used: ["refund-policy.pdf"], latency_ms: 420, tokens: 86 }, [{ name: "model_id", location: "path", required: true, description: "Configured SkyBeak model ID.", type: "string" }]),
      endpoint("skybeak-models", "GET", "/models", "List configured models available to the authenticated user.", undefined, undefined, { models: [{ id: "model_01", name: "Operations Assistant", status: "READY" }] }),
      endpoint("skybeak-history", "GET", "/models/{model_id}/chat/history", "Read recent chat history for a configured model.", undefined, undefined, { messages: [] }, [{ name: "model_id", location: "path", required: true, description: "Configured SkyBeak model ID.", type: "string" }]),
    ],
    pricingPlans: plans("$0.002 / 1K tokens", 1200, 500000),
    status: "Published",
  },
];

export async function getMarketplaceApis(): Promise<MarketplaceApi[]> {
  return firstPartyApis;
}

export async function getMarketplaceApiBySlug(slug: string): Promise<MarketplaceApi | null> {
  const apis = await getMarketplaceApis();
  return apis.find((api) => api.slug === slug) ?? null;
}

export const API_CATEGORIES: ApiCategory[] = [
  "AI & NLP",
  "Voice & Communications",
];

export const API_AUTH_METHODS: ApiAuthMethod[] = [
  "Bearer Token",
];

export const API_PRICING_MODELS: ApiPricingModel[] = [
  "pay_per_request",
  "monthly_subscription",
  "tiered",
];
