import { skybeakApi, type CatalogModel } from "./skybeakApi";
import type { MarketplaceModel } from "@/components/model-hub/types";

const fallbackSkyBeakModels: CatalogModel[] = [
  {
    id: "skybeak-general-llama3",
    name: "Meta-Llama-3-8B-Instruct",
    category: "general",
    industry: null,
    base_hf_repo: "meta-llama/Meta-Llama-3-8B-Instruct",
    adapter_name: null,
    description: "Via Codos general-purpose reasoning and instruction model.",
    default_system_prompt: "You are a helpful, accurate AI assistant.",
  },
  {
    id: "skybeak-general-qwen25",
    name: "Qwen2.5-7B-Instruct",
    category: "general",
    industry: null,
    base_hf_repo: "Qwen/Qwen2.5-7B-Instruct",
    adapter_name: null,
    description: "Fast multilingual instruction model for coding and enterprise workflows.",
    default_system_prompt: "You are Qwen, a concise and capable coding assistant.",
  },
  {
    id: "skybeak-sme-v4",
    name: "SkyBeak SME Daily Business v4",
    category: "industry",
    industry: "SME & Daily Business",
    base_hf_repo: "meta-llama/Meta-Llama-3-8B-Instruct",
    adapter_name: "sme_v4",
    description: "RAG-aware champion model for SME operations, SOPs, invoicing, and daily business.",
    default_system_prompt: "You are SkyBeak SME Business AI. Use retrieved context to provide accurate operational guidance.",
  },
  {
    id: "skybeak-retail-ecom-mfg-v4",
    name: "SkyBeak Retail, E-commerce & Manufacturing v4",
    category: "industry",
    industry: "Retail, E-commerce & Manufacturing",
    base_hf_repo: "meta-llama/Meta-Llama-3-8B-Instruct",
    adapter_name: "retail_ecom_mfg_v4",
    description: "Specialized support for retail, commerce, inventory, returns, and manufacturing quality.",
    default_system_prompt: "You are SkyBeak Retail & Manufacturing AI.",
  },
  {
    id: "skybeak-healthcare-v4",
    name: "SkyBeak Healthcare & Clinical v4",
    category: "industry",
    industry: "Healthcare",
    base_hf_repo: "meta-llama/Meta-Llama-3-8B-Instruct",
    adapter_name: "healthcare_v4",
    description: "RAG-aware clinical and healthcare assistant fine-tuned for controlled enterprise knowledge.",
    default_system_prompt: "You are SkyBeak Healthcare AI.",
  },
];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function normalizeSkyBeak(model: CatalogModel): MarketplaceModel {
  const industry = model.category === "industry";
  const latency = model.adapter_name ? 680 : 420;
  return {
    id: model.id,
    slug: slugify(model.name),
    name: model.name,
    tagline: industry
      ? `Industry-tuned ${model.industry ?? "AI"} specialist`
      : "High-performance instruction model",
    description: model.description,
    providerType: "via_codos",
    developerName: "Via Codos",
    developerVerified: true,
    supportContact: "support@viacodos.com",
    category: industry ? "Industry-specific AI" : "Text generation & LLMs",
    version: model.adapter_name ? "v4" : "2024",
    architecture: model.base_hf_repo.includes("Llama") ? "Decoder-only Transformer" : "Decoder-only Transformer",
    framework: "PyTorch",
    baseModel: model.base_hf_repo,
    license: model.base_hf_repo.includes("Meta") ? "Llama 3 Community License" : "Apache 2.0",
    hostingMethod: "codos_hosted",
    supportedLanguages: ["English", "Spanish", "French", "German", "Portuguese"],
    useCases: industry
      ? ["Domain Q&A", "Document-grounded assistance", "Operational automation"]
      : ["Text generation", "Coding assistance", "Enterprise chat"],
    limitations: "May require domain-specific retrieval context for regulated or highly specialized decisions.",
    inputSchema: {
      type: "object",
      properties: {
        systemPrompt: { type: "string", description: "System instructions" },
        prompt: { type: "string", description: "User prompt" },
        temperature: { type: "number", minimum: 0, maximum: 2 },
        maxTokens: { type: "integer", minimum: 64, maximum: 4096 },
      },
      required: ["prompt"],
    },
    outputSchema: {
      type: "object",
      properties: {
        response: { type: "string" },
        usage: { type: "object" },
        latencyMs: { type: "number" },
      },
    },
    sampleInputs: [
      "Summarize the key risks in this quarterly operations report.",
      "Draft a clear response to a customer support escalation.",
      "Create a production-safe SQL troubleshooting plan.",
    ],
    pricingModel: "per_token",
    priceDisplay: "$0.0008",
    unitLabel: "per 1K tokens",
    avgLatencyMs: latency,
    status: "Published",
    inputType: "Text",
    skybeakCatalogId: model.id,
    plans: [
      { name: "Pay-as-you-go", description: "Flexible token billing", price: "$0.0008 / 1K tokens" },
      { name: "Developer", description: "Monthly quota and priority routing", price: "$49 / month" },
    ],
  };
}

export async function getMarketplaceModels(): Promise<MarketplaceModel[]> {
  let skyModels = fallbackSkyBeakModels;
  try {
    const catalog = await skybeakApi.getCatalog();
    if (catalog.general_models.length || catalog.industry_models.length) {
      skyModels = [...catalog.general_models, ...catalog.industry_models];
    }
  } catch {
    // Keep the official model catalog available when the backend is offline.
  }

  const uniqueSkyModels = new Map<string, CatalogModel>();
  for (const model of [...skyModels, ...fallbackSkyBeakModels]) {
    const key = slugify(model.name);
    if (!uniqueSkyModels.has(key)) uniqueSkyModels.set(key, model);
  }
  return Array.from(uniqueSkyModels.values(), normalizeSkyBeak);
}

export async function getMarketplaceModelBySlug(slug: string): Promise<MarketplaceModel | null> {
  const models = await getMarketplaceModels();
  return models.find((model) => model.slug === slug) ?? null;
}
