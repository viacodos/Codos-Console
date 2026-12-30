"use client";

// Sky Beak AI section of Codos Console.
//
// One simple path:
//   Sky Beak  →  pick a type (General / Industry)  →  pick a model (what it does)  →  name it
//            →  1. add knowledge (documents / database, optional)  →  2. generate + copy API key  →  3. chat or use the API
// "My models" live on the Sky Beak home page; "Usage" shows requests and tokens.
// The breadcrumb follows the parent of each screen.
// Same backend calls as before (src/lib/skybeakApi.ts) — only the screens changed.

import React, { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ServiceSessionAction } from "@/components/auth/ServiceSessionAction";
import ServiceAuthModal from "@/components/auth/ServiceAuthModal";
import { useAuth } from "@/context/AuthContext";
import { reportServiceError } from "@/lib/serviceErrorState";
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Bot,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Database,
  Download,
  FileText,
  KeyRound,
  Loader2,
  MessageSquare,
  PlusCircle,
  Send,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  Trash2,
  UploadCloud,
  User,
  Zap,
} from "lucide-react";
import {
  skybeakApi,
  CatalogModel,
  ConfiguredModelItem,
  KnowledgeSourceItem,
  ApiKeyItem,
  ProcessingJobItem,
} from "@/lib/skybeakApi";

/** Kept for the console dashboard: which screen to open first. */
export type SkyBeakSubView = "models" | "industry" | "training" | "chatbot" | "dashboard";

interface SkyBeakAiWorkspaceProps {
  initialSubView?: SkyBeakSubView;
  isLightTheme?: boolean;
  /** No longer used: Sky Beak never jumps to another product's page. */
  onOpenApiCatalog?: () => void;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: string[];
  latencyMs?: number;
}

type Category = "general" | "industry";

const INDUSTRY_ICONS: Record<string, React.ElementType> = {
  "SME & Daily Business": Briefcase,
  "Retail, E-commerce & Manufacturing": ShoppingBag,
  Healthcare: Stethoscope,
};

const CATEGORY_INFO: Record<Category, { title: string; tagline: string; about: string; icon: React.ElementType }> = {
  general: {
    title: "General AI",
    tagline: "Ready to use for any topic",
    about: "An all-round assistant. Use it as it is, or give it your own documents and database so it answers about your business.",
    icon: Sparkles,
  },
  industry: {
    title: "Industry AI",
    tagline: "Already trained for one kind of business",
    about: "Models tuned for small business, retail and manufacturing, or healthcare. Add your own data so it knows your company.",
    icon: Building2,
  },
};

const STATUS: Record<ConfiguredModelItem["status"], { label: string; cls: string }> = {
  DRAFT: { label: "Not generated yet", cls: "text-amber-500 border-amber-500/40" },
  PROCESSING: { label: "Generating…", cls: "text-[#14B8A6] border-[#14B8A6]/60" },
  READY: { label: "Ready", cls: "text-emerald-500 border-emerald-500/40" },
  FAILED: { label: "Failed", cls: "text-red-500 border-red-500/40" },
};

// ====================================================================== navigation
type Screen =
  | { name: "home" }
  | { name: "category"; cat: Category }
  | { name: "base"; baseId: string }
  | { name: "build"; modelId: string }
  | { name: "model"; modelId: string; tab?: "chat" | "api" }
  | { name: "usage" };

const HOME: Screen = { name: "home" };

function initialScreen(v: SkyBeakSubView): Screen {
  if (v === "industry") return { name: "category", cat: "industry" };
  if (v === "dashboard") return { name: "usage" };
  return HOME;
}

const cx = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(" ");
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : "Never");

// ---------------------------------------------------------------- small UI pieces (Sky Beak only)
function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={cx("rounded-2xl glass-panel border border-[#F1F5F9]/12", className)}>{children}</div>;
}

function Btn({
  variant = "primary",
  size = "md",
  className = "",
  loading,
  children,
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md"; loading?: boolean }) {
  const v = {
    primary: "codos-cta-btn bg-[#14B8A6] hover:bg-[#0D9488] text-[#0F172A] shadow-lg",
    secondary: "border border-[#F1F5F9]/15 text-[#F1F5F9] hover:border-[#14B8A6]/60 hover:text-[#14B8A6]",
    ghost: "text-[#F1F5F9]/75 hover:bg-[#14B8A6]/10 hover:text-[#14B8A6]",
    danger: "border border-red-500/40 text-red-500 hover:bg-red-500/10",
  }[variant];
  return (
    <button
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-xl font-bold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
        size === "sm" ? "px-3 py-1.5 text-xs" : "px-4 py-2.5 text-sm",
        v,
        className
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

function CopyBtn({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Btn
      variant="secondary"
      size="sm"
      onClick={() => {
        navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
    >
      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      {copied ? "Copied!" : label}
    </Btn>
  );
}

function StatusBadge({ status }: { status: ConfiguredModelItem["status"] }) {
  const s = STATUS[status] || STATUS.DRAFT;
  return <span className={cx("inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-bold", s.cls)}>{s.label}</span>;
}

function Loading() {
  return (
    <div className="space-y-8" role="status" aria-busy="true" aria-label="Loading SkyBeak AI models">
      <div className="space-y-4">
        <div className="space-y-2" aria-hidden="true">
          <span className="codos-skel h-7 w-56 rounded-lg" />
          <span className="codos-skel h-4 w-72 max-w-full rounded-md" />
        </div>
        <div className="grid md:grid-cols-2 gap-5">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl glass-panel border border-[#F1F5F9]/10 p-6 flex gap-4"
              aria-hidden="true"
            >
              <span className="codos-skel w-12 h-12 rounded-2xl shrink-0" />
              <div className="flex-1 space-y-2.5">
                <span className="codos-skel h-5 w-32 rounded-md" />
                <span className="codos-skel h-3.5 w-44 rounded" />
                <span className="codos-skel h-3 w-full rounded" />
                <span className="codos-skel h-3 w-5/6 rounded" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-4" aria-hidden="true">
        <div className="space-y-2">
          <span className="codos-skel h-6 w-36 rounded-lg" />
          <span className="codos-skel h-3.5 w-64 max-w-full rounded-md" />
        </div>
        <div className="rounded-2xl glass-panel border border-[#F1F5F9]/10 p-8 flex flex-col items-center gap-3">
          <span className="codos-skel w-9 h-9 rounded-xl" />
          <span className="codos-skel h-4 w-36 rounded" />
          <span className="codos-skel h-3 w-56 max-w-full rounded" />
        </div>
      </div>
    </div>
  );
}

const inputCls =
  "w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-[#F1F5F9]/15 text-sm text-[#F1F5F9] outline-none focus:border-[#14B8A6] placeholder:text-[#94A3B8]";

function StepBar({ step }: { step: 1 | 2 | 3 }) {
  const steps = ["Add knowledge", "Generate & get API key", "Chat or use the API"];
  return (
    <div className="flex items-center gap-2 flex-wrap">
      {steps.map((label, i) => {
        const n = i + 1;
        return (
          <React.Fragment key={label}>
            {i > 0 && <span className="w-6 h-px bg-[#F1F5F9]/15" />}
            <span
              className={cx(
                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border",
                n === step
                  ? "border-[#14B8A6] bg-[#14B8A6]/15 text-[#14B8A6]"
                  : n < step
                    ? "border-emerald-500/40 text-emerald-500"
                    : "border-[#F1F5F9]/12 text-[#F1F5F9]/60"
              )}
            >
              {n < step ? <Check className="w-3 h-3" /> : <span>{n}</span>}
              <span>{label}</span>
            </span>
          </React.Fragment>
        );
      })}
    </div>
  );
}

// ====================================================================== root
export const SkyBeakAiWorkspace: React.FC<SkyBeakAiWorkspaceProps> = ({ initialSubView = "models" }) => {
  const [screen, setScreen] = useState<Screen>(() => initialScreen(initialSubView));
  const [online, setOnline] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const { user } = useAuth();
  const [general, setGeneral] = useState<CatalogModel[]>([]);
  const [industry, setIndustry] = useState<CatalogModel[]>([]);
  const [ownedModels, setOwnedModels] = useState<{ owner: string; list: ConfiguredModelItem[] }>();
  const models = ownedModels && ownedModels.owner === user?.id ? ownedModels.list : [];
  const topRef = useRef<HTMLDivElement>(null);

  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (error || !online) reportServiceError("skybeak");
  }, [error, online]);
  // Reload the catalog and "My models" (after creating or generating a model)
  const loadAll = useCallback(() => {
    setError(null);
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    let alive = true;
    skybeakApi.getCatalog()
      .then((catalog) => {
        if (alive) {
          setGeneral(catalog.general_models);
          setIndustry(catalog.industry_models);
          setOnline(true);
        }
      })
      .catch(() => alive && setOnline(false))
      .finally(() => alive && setLoaded(true));
    if (user) {
      skybeakApi.listModels()
        .then((list) => alive && setOwnedModels({ owner: user.id, list }))
        .catch(() => alive && setError("Could not load your models. Retry."));
    }
    return () => {
      alive = false;
    };
  }, [version, user]);

  const go = (s: Screen) => {
    setError(null);
    setScreen(s);
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const allBases = [...general, ...industry];
  const baseOf = (id: string) => allBases.find((b) => b.id === id);
  const modelOf = (id: string) => models.find((m) => m.id === id);

  const parentOf = (s: Screen): Screen | null => {
    switch (s.name) {
      case "home":
        return null;
      case "category":
      case "usage":
      case "model":
        return HOME;
      case "base":
        return { name: "category", cat: baseOf(s.baseId)?.category === "industry" ? "industry" : "general" };
      case "build":
        return { name: "model", modelId: s.modelId };
    }
  };
  const labelOf = (s: Screen): string => {
    switch (s.name) {
      case "home":
        return "Home";
      case "category":
        return CATEGORY_INFO[s.cat].title;
      case "base":
        return baseOf(s.baseId)?.name || "Model";
      case "build":
        return "Knowledge & generate";
      case "model":
        return modelOf(s.modelId)?.name || "My model";
      case "usage":
        return "Usage";
    }
  };
  const trail: Screen[] = [];
  for (let cur: Screen | null = screen; cur; cur = parentOf(cur)) trail.unshift(cur);
  const base = screen.name === "base" ? baseOf(screen.baseId) : undefined;

  return (
    <div ref={topRef} className="space-y-6 animate-in fade-in duration-200 scroll-mt-24">
      {/* -------- header -------- */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-white p-1.5 shadow border border-black/10 flex items-center justify-center shrink-0">
            <Image src="/assets/sky-beak-llm-logo.jpg" alt="Sky Beak logo" width={44} height={44} className="object-contain w-full h-full" />
          </div>
          <div className="space-y-1.5 min-w-0">
            <nav aria-label="Breadcrumb" className="flex items-center flex-wrap gap-1 text-xs font-semibold">
              <span className="text-[#14B8A6] font-bold tracking-wider mr-1">SKY BEAK AI</span>
              {trail.map((s, i) => (
                <React.Fragment key={i}>
                  <ChevronRight className="w-3.5 h-3.5 text-[#F1F5F9]/40" />
                  {i === trail.length - 1 ? (
                    <span aria-current="page" className="text-[#F1F5F9]">{labelOf(s)}</span>
                  ) : (
                    <button onClick={() => go(s)} className="text-[#F1F5F9]/65 hover:text-[#14B8A6] cursor-pointer">
                      {labelOf(s)}
                    </button>
                  )}
                </React.Fragment>
              ))}
            </nav>
            {screen.name === "home" && (
              <div className="text-sm text-[#F1F5F9]/70">Build your own AI assistant, then chat with it or use it from your app.</div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ServiceSessionAction serviceName="SkyBeak" />
          <Btn size="sm" variant={screen.name === "home" ? "primary" : "secondary"} onClick={() => go(HOME)}>
            <Bot className="w-3.5 h-3.5" /> My models
          </Btn>
          <Btn size="sm" variant={screen.name === "usage" ? "primary" : "secondary"} onClick={() => go({ name: "usage" })}>
            <BarChart3 className="w-3.5 h-3.5" /> Usage
          </Btn>
        </div>
      </div>

      {!online && (
        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-sm text-[#F1F5F9] space-y-1">
          <div className="font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-500" /> The Sky Beak server isn&apos;t running
          </div>
          <div className="text-xs text-[#F1F5F9]/75">
            Start the backend (port 8000), then{" "}
            <button onClick={loadAll} className="underline font-bold cursor-pointer">
              try again
            </button>
            .
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/40 text-sm text-[#F1F5F9] flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-500 shrink-0" /> {error}
          </span>
          <div className="flex gap-3"><button onClick={loadAll} className="text-xs underline cursor-pointer">Retry</button><button onClick={() => setError(null)} className="text-xs underline cursor-pointer">Dismiss</button></div>
          <button onClick={() => setAuthOpen(true)} className="text-xs underline cursor-pointer">Login / Sign Up to Save</button>
        </div>
      )}
      {!online && !user && <button onClick={() => setAuthOpen(true)} className="text-xs font-bold text-[#14B8A6] underline">Login / Sign Up to Save</button>}
      <ServiceAuthModal open={authOpen} serviceName="SkyBeak" onClose={() => setAuthOpen(false)} />

      {/* -------- screens -------- */}
      {!loaded ? (
        <Loading />
      ) : screen.name === "home" ? (
        <HomeScreen models={models} baseOf={baseOf} counts={{ general: general.length, industry: industry.length }} go={go} />
      ) : screen.name === "category" ? (
        <CategoryScreen cat={screen.cat} bases={screen.cat === "general" ? general : industry} go={go} />
      ) : screen.name === "base" ? (
        base ? (
          <BaseScreen
            key={base.id}
            base={base}
            go={go}
            onError={setError}
            onCreated={(m) => {
              loadAll();
              go({ name: "build", modelId: m.id });
            }}
          />
        ) : (
          <Loading />
        )
      ) : screen.name === "build" ? (
        <BuildScreen key={screen.modelId} modelId={screen.modelId} go={go} onError={setError} onChanged={loadAll} />
      ) : screen.name === "model" ? (
        <ModelScreen key={screen.modelId} modelId={screen.modelId} initialTab={screen.tab || "chat"} baseOf={baseOf} go={go} onError={setError} />
      ) : (
        <UsageScreen models={models} onError={setError} />
      )}
    </div>
  );
};

// ====================================================================== home
function HomeScreen({
  models,
  baseOf,
  counts,
  go,
}: {
  models: ConfiguredModelItem[];
  baseOf: (id: string) => CatalogModel | undefined;
  counts: Record<Category, number>;
  go: (s: Screen) => void;
}) {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-[#F1F5F9]">Create a new AI model</h1>
          <p className="text-sm text-[#F1F5F9]/70 mt-1">Pick a type to see the models you can start from.</p>
        </div>
        <div className="grid md:grid-cols-2 gap-5">
          {(["general", "industry"] as const).map((c) => {
            const info = CATEGORY_INFO[c];
            const Icon = info.icon;
            return (
              <button
                key={c}
                onClick={() => go({ name: "category", cat: c })}
                className="text-left rounded-2xl glass-panel border border-[#F1F5F9]/12 hover:border-[#14B8A6] p-6 flex gap-4 transition-colors cursor-pointer group"
              >
                <span className="w-12 h-12 rounded-2xl bg-[#14B8A6]/15 text-[#14B8A6] flex items-center justify-center shrink-0">
                  <Icon className="w-6 h-6" />
                </span>
                <span className="space-y-1.5">
                  <span className="block text-lg font-bold text-[#F1F5F9]">{info.title}</span>
                  <span className="block text-sm text-[#14B8A6] font-semibold">{info.tagline}</span>
                  <span className="block text-xs text-[#F1F5F9]/70 leading-relaxed">{info.about}</span>
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#14B8A6] pt-1">
                    See {counts[c]} model{counts[c] === 1 ? "" : "s"} <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-[#F1F5F9]">My models</h2>
          <p className="text-sm text-[#F1F5F9]/70 mt-1">Open one to chat with it, get API keys, or add more knowledge.</p>
        </div>
        {models.length === 0 ? (
          <Panel className="p-10 text-center">
            <Bot className="w-8 h-8 text-[#14B8A6] mx-auto mb-3" />
            <div className="text-base font-bold text-[#F1F5F9]">No models yet</div>
            <div className="text-sm text-[#F1F5F9]/70 mt-1">Pick General AI or Industry AI above to create your first one.</div>
          </Panel>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {models.map((m) => (
              <button
                key={m.id}
                onClick={() => go(m.status === "DRAFT" ? { name: "build", modelId: m.id } : { name: "model", modelId: m.id })}
                className="text-left rounded-2xl glass-panel border border-[#F1F5F9]/12 hover:border-[#14B8A6] p-5 space-y-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <Bot className="w-5 h-5 text-[#14B8A6]" />
                  <StatusBadge status={m.status} />
                </div>
                <div>
                  <div className="text-sm font-bold text-[#F1F5F9] break-all">{m.name}</div>
                  <div className="text-xs text-[#F1F5F9]/65 mt-0.5">{baseOf(m.base_model_id)?.name || m.industry || "General AI"}</div>
                </div>
                <div className="text-xs font-bold text-[#14B8A6] inline-flex items-center gap-1">
                  {m.status === "DRAFT" ? "Continue setup" : "Open"} <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ====================================================================== category → starting models
function CategoryScreen({ cat, bases, go }: { cat: Category; bases: CatalogModel[]; go: (s: Screen) => void }) {
  const info = CATEGORY_INFO[cat];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#F1F5F9]">{info.title} models</h1>
        <p className="text-sm text-[#F1F5F9]/70 mt-1 max-w-2xl">{info.about}</p>
      </div>
      {bases.length === 0 ? (
        <Panel className="p-8 text-center text-sm text-[#F1F5F9]/70">No models in this group yet.</Panel>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {bases.map((b) => {
            const Icon = (b.industry && INDUSTRY_ICONS[b.industry]) || info.icon;
            return (
              <button
                key={b.id}
                onClick={() => go({ name: "base", baseId: b.id })}
                className="text-left rounded-2xl glass-panel border border-[#F1F5F9]/12 hover:border-[#14B8A6] p-5 flex flex-col gap-3 transition-colors cursor-pointer group"
              >
                <span className="w-10 h-10 rounded-xl bg-[#14B8A6]/15 text-[#14B8A6] flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </span>
                <span className="flex-1">
                  {b.industry && <span className="block text-[11px] font-bold text-[#14B8A6] uppercase">{b.industry}</span>}
                  <span className="block text-base font-bold text-[#F1F5F9]">{b.name}</span>
                  <span className="block text-xs text-[#F1F5F9]/70 mt-1 leading-relaxed">{b.description}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#14B8A6]">
                  Choose <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ====================================================================== one starting model → name it
function BaseScreen({
  base,
  go,
  onError,
  onCreated,
}: {
  base: CatalogModel;
  go: (s: Screen) => void;
  onError: (m: string) => void;
  onCreated: (m: ConfiguredModelItem) => void;
}) {
  const [name, setName] = useState(`my-${slug(base.name)}`);
  const [prompt, setPrompt] = useState(base.default_system_prompt);
  const [busy, setBusy] = useState(false);
  const Icon = (base.industry && INDUSTRY_ICONS[base.industry]) || (base.category === "industry" ? Building2 : Sparkles);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const m = await skybeakApi.createModel({
        name: name.trim() || slug(base.name),
        base_model_id: base.id,
        system_prompt: prompt.trim() || base.default_system_prompt,
      });
      onCreated(m);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not create the model");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-5 gap-6 items-start">
      <Panel className="lg:col-span-3 p-7 space-y-5">
        <div className="flex items-center gap-4">
          <span className="w-14 h-14 rounded-2xl bg-[#14B8A6]/15 text-[#14B8A6] flex items-center justify-center shrink-0">
            <Icon className="w-7 h-7" />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-[#F1F5F9]">{base.name}</h1>
            <p className="text-sm text-[#14B8A6] font-semibold">{base.industry || CATEGORY_INFO.general.tagline}</p>
          </div>
        </div>
        <p className="text-sm text-[#F1F5F9]/80 leading-relaxed">{base.description}</p>
        <div className="space-y-2.5">
          <div className="text-sm font-bold text-[#F1F5F9]">What happens next</div>
          {[
            ["Name your model", "You get your own copy of this model."],
            ["Add knowledge (optional)", "Upload documents or connect a database so it knows your business."],
            ["Generate and get your API key", "Then chat with it here, or call it from your own app."],
          ].map(([t, d], i) => (
            <div key={t} className="flex gap-3">
              <span className="w-6 h-6 rounded-full bg-[#14B8A6] text-[#0F172A] text-[11px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
              <span>
                <span className="block text-sm font-bold text-[#F1F5F9]">{t}</span>
                <span className="block text-xs text-[#F1F5F9]/65">{d}</span>
              </span>
            </div>
          ))}
        </div>
      </Panel>

      <Panel className="lg:col-span-2 p-6 border-[#14B8A6]/60">
        <form onSubmit={create} className="space-y-4">
          <h2 className="text-base font-bold text-[#F1F5F9]">Create your model</h2>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[#F1F5F9]/85">Model name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={cx(inputCls, "font-mono")} placeholder="e.g. acme-support-assistant" required />
            <span className="block text-[11px] text-[#F1F5F9]/60">Short and simple. You&apos;ll see it in My models.</span>
          </label>
          <details className="group rounded-xl border border-[#F1F5F9]/12 bg-[#0B1324]/50 hover:border-[#14B8A6]/40 open:border-[#14B8A6]/45 overflow-hidden transition-colors">
            <summary className="flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden hover:bg-[#14B8A6]/5 transition-colors">
              <span className="flex items-center gap-2.5 min-w-0">
                <SlidersHorizontal className="w-4 h-4 shrink-0 text-[#14B8A6]" aria-hidden="true" />
                <span className="text-xs font-bold text-[#F1F5F9]/90 truncate">How it should behave</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border border-[#F1F5F9]/12 bg-[#F1F5F9]/5 text-[#F1F5F9]/60">Optional</span>
              </span>
              <ChevronDown className="w-4 h-4 shrink-0 text-[#F1F5F9]/60 transition-transform duration-200 group-open:rotate-180 group-open:text-[#14B8A6]" aria-hidden="true" />
            </summary>
            <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[#F1F5F9]/10">
              <textarea rows={5} value={prompt} onChange={(e) => setPrompt(e.target.value)} className={cx(inputCls, "text-xs")} />
              <span className="block text-[11px] text-[#F1F5F9]/60 mt-1.5">Already filled in with a good default. Change it only if you want a different tone or rules.</span>
            </div>
          </details>
          <Btn type="submit" loading={busy} className="w-full">
            Create model <ArrowRight className="w-4 h-4" />
          </Btn>
          <Btn type="button" variant="ghost" className="w-full" onClick={() => go({ name: "category", cat: base.category === "industry" ? "industry" : "general" })}>
            Pick a different model
          </Btn>
        </form>
      </Panel>
    </div>
  );
}

// ====================================================================== model data
function useModel(modelId: string, onError: (m: string) => void) {
  const [failed, setFailed] = useState(false);
  const [model, setModel] = useState<ConfiguredModelItem | null>(null);
  const [sources, setSources] = useState<KnowledgeSourceItem[]>([]);
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [job, setJob] = useState<ProcessingJobItem | null>(null);

  const fetchDetails = useCallback(
    () =>
      skybeakApi.getModelDetails(modelId).then(
        (d) => d,
        (e) => {
          setFailed(true);
          onError(e instanceof Error ? e.message : "Could not load this model");
          return null;
        }
      ),
    [modelId, onError]
  );
  const apply = (d: Awaited<ReturnType<typeof skybeakApi.getModelDetails>>) => {
    setFailed(false);
    setModel(d.model);
    setSources(d.knowledge_sources);
    setKeys(d.api_keys);
    setJob(d.latest_job);
  };

  const reload = useCallback(async () => {
    const d = await fetchDetails();
    if (d) {
      setFailed(false);
      setModel(d.model);
      setSources(d.knowledge_sources);
      setKeys(d.api_keys);
      setJob(d.latest_job);
    }
  }, [fetchDetails]);

  useEffect(() => {
    let alive = true;
    fetchDetails().then((d) => {
      if (alive && d) apply(d);
    });
    return () => {
      alive = false;
    };
  }, [fetchDetails]);

  return { model, sources, keys, job, setJob, reload, failed };
}

// ====================================================================== 1 + 2. knowledge & generate
function BuildScreen({
  modelId,
  go,
  onError,
  onChanged,
}: {
  modelId: string;
  go: (s: Screen) => void;
  onError: (m: string) => void;
  onChanged: () => void;
}) {
  const { model, sources, job, setJob, reload, failed } = useModel(modelId, onError);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [keySaved, setKeySaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [showDb, setShowDb] = useState(false);
  const [dbType, setDbType] = useState<"postgresql" | "mysql" | "mssql">("postgresql");
  const [dbLabel, setDbLabel] = useState("Company database");
  const [dbUri, setDbUri] = useState("");
  const [tables, setTables] = useState<string[]>([]);
  const [columns, setColumns] = useState<Record<string, { name: string; data_type: string }[]>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [starting, setStarting] = useState(false);
  const pendingDocuments = sources.some(source => source.source_type === "document" && source.status === "PENDING");
  useEffect(() => {
    if (!pendingDocuments) return;
    const timer = window.setInterval(() => void reload(), 2500);
    return () => window.clearInterval(timer);
  }, [pendingDocuments, reload]);

  // Follow the generation job until it finishes
  useEffect(() => {
    if (!job || (job.status !== "QUEUED" && job.status !== "RUNNING")) return;
    const t = setInterval(async () => {
      try {
        const j = await skybeakApi.getJobStatus(job.id);
        setJob(j);
        if (j.status === "COMPLETED" || j.status === "FAILED") {
          clearInterval(t);
          await reload();
          onChanged();
        }
      } catch (e) {
        clearInterval(t);
        onError(e instanceof Error ? e.message : "Could not check generation progress");
        setJob((current) => current ? { ...current, status: "FAILED", error_message: "Could not check progress. Retry generation." } : current);
      }
    }, 1200);
    return () => clearInterval(t);
  }, [job, setJob, reload, onChanged, onError]);

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      await skybeakApi.uploadDocuments(modelId, Array.from(files));
      await reload();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const testDb = async () => {
    setTesting(true);
    try {
      const r = await skybeakApi.testDatabase(dbUri);
      setTables(r.tables);
      setColumns(r.columns);
      setPicked(r.tables);
    } catch (e) {
      const detail = e instanceof Error ? e.message : "";
      onError(
        "Couldn't connect to that database. Check the address, username and password, and that the database accepts outside connections." +
          (detail ? ` (Details: ${detail.slice(0, 140)}${detail.length > 140 ? "…" : ""})` : "")
      );
    } finally {
      setTesting(false);
    }
  };

  const saveDb = async () => {
    try {
      await skybeakApi.connectDatabase(modelId, {
        db_type: dbType,
        db_label: dbLabel.trim() || "Connected database",
        connection_uri: dbUri,
        selected_tables: picked.length ? picked : undefined,
      });
      setDbUri("");
      setTables([]);
      setColumns({});
      setShowDb(false);
      await reload();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not save the database");
    }
  };

  const remove = async (id: string) => {
    try {
      await skybeakApi.removeSource(modelId, id);
      await reload();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not remove it");
    }
  };

  const generate = async () => {
    setStarting(true);
    try {
      const r = await skybeakApi.generateModel(modelId);
      if (r.initial_api_key) {
        setRevealedKey(r.initial_api_key);
        setKeySaved(false);
      }
      setJob(await skybeakApi.getJobStatus(r.job_id));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not start generating");
    } finally {
      setStarting(false);
    }
  };

  if (!model) return failed ? <Panel className="p-5"><Btn onClick={() => void reload()}>Retry loading model</Btn></Panel> : <Loading />;

  const running = job?.status === "QUEUED" || job?.status === "RUNNING";
  // General AI models are usable for chat straight away (status READY) but have no API key and none of
  // your knowledge until they are generated, so "built" means a generation job actually finished.
  const built = job?.status === "COMPLETED";
  const ready = model.status === "READY" && !running;
  const step: 1 | 2 | 3 = running ? 2 : built && ready ? 3 : sources.length > 0 ? 2 : 1;
  const mustSaveKey = !!revealedKey && !keySaved;

  return (
    <div className="space-y-6">
      <StepBar step={step} />
      <div>
        <h1 className="text-2xl font-bold text-[#F1F5F9] break-all">{model.name}</h1>
        <p className="text-sm text-[#F1F5F9]/70 mt-1">Give it your documents or database so it answers about your business, then generate it.</p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* ---------- step 1: knowledge ---------- */}
        <div className="lg:col-span-7 space-y-4">
          <div className="text-sm font-bold text-[#F1F5F9]">1. Add knowledge (optional)</div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              upload(e.dataTransfer.files);
            }}
            onClick={() => fileRef.current?.click()}
            className={cx(
              "p-7 rounded-2xl glass-panel border-2 border-dashed text-center space-y-2 cursor-pointer transition-colors",
              dragging ? "border-[#14B8A6] bg-[#14B8A6]/10" : "border-[#F1F5F9]/15 hover:border-[#14B8A6]"
            )}
          >
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".pdf,.docx,.jsonl,.json,.csv,.md,.txt,.yaml"
              onChange={(e) => upload(e.target.files)}
              className="hidden"
            />
            {uploading ? <Loader2 className="w-8 h-8 text-[#14B8A6] mx-auto animate-spin" /> : <UploadCloud className="w-8 h-8 text-[#14B8A6] mx-auto" />}
            <div className="text-sm font-bold text-[#F1F5F9]">{uploading ? "Uploading…" : "Drop documents here or click to choose"}</div>
            <div className="text-xs text-[#F1F5F9]/65">PDF, Word, TXT, CSV, JSON, YAML or Markdown</div>
          </div>

          <Panel className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#14B8A6]" />
                <span className="text-sm font-bold text-[#F1F5F9]">Connect a database</span>
              </div>
              {!showDb && (
                <Btn size="sm" variant="secondary" onClick={() => setShowDb(true)}>
                  <PlusCircle className="w-3.5 h-3.5" /> Connect
                </Btn>
              )}
            </div>
            {!showDb ? (
              <p className="text-xs text-[#F1F5F9]/65">PostgreSQL, MySQL or SQL Server. Use a read-only user: Sky Beak only reads.</p>
            ) : (
              <div className="space-y-3">
                <div className="grid sm:grid-cols-3 gap-3">
                  <select value={dbType} onChange={(e) => setDbType(e.target.value as typeof dbType)} className={cx(inputCls, "bg-[#0F172A]")}>
                    <option className="bg-[#0B1120] text-slate-100" value="postgresql">
                      PostgreSQL
                    </option>
                    <option className="bg-[#0B1120] text-slate-100" value="mysql">
                      MySQL / MariaDB
                    </option>
                    <option className="bg-[#0B1120] text-slate-100" value="mssql">
                      SQL Server
                    </option>
                  </select>
                  <input value={dbLabel} onChange={(e) => setDbLabel(e.target.value)} placeholder="Name, e.g. Shop database" className={cx(inputCls, "sm:col-span-2")} />
                </div>
                <input
                  type="password"
                  value={dbUri}
                  onChange={(e) => {
                    setDbUri(e.target.value);
                    setTables([]);
                  }}
                  placeholder="postgresql://readonly_user:password@host:5432/dbname"
                  className={cx(inputCls, "font-mono text-xs")}
                />
                {tables.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-[#14B8A6]">Connected. Pick the tables to use ({picked.length} picked):</div>
                    <div className="flex flex-wrap gap-1.5">
                      {tables.map((t) => {
                        const on = picked.includes(t);
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setPicked((p) => (on ? p.filter((x) => x !== t) : [...p, t]))}
                            className={cx(
                              "px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer border",
                              on ? "bg-[#14B8A6] text-[#0F172A] font-bold border-[#14B8A6]" : "text-[#F1F5F9]/70 border-[#F1F5F9]/15"
                            )}
                          >
                            {t}
                          </button>
                        );
                      })}
                    </div>
                    <div className="space-y-1 text-[11px] text-[#F1F5F9]/65">
                      {tables.map((t) => <div key={t}><span className="font-bold text-[#F1F5F9]">{t}:</span> {(columns[t] || []).map((c) => `${c.name} (${c.data_type})`).join(", ")}</div>)}
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap gap-2 justify-end">
                  <Btn size="sm" variant="ghost" onClick={() => setShowDb(false)}>
                    Cancel
                  </Btn>
                  {tables.length === 0 ? (
                    <Btn size="sm" loading={testing} disabled={!dbUri.trim()} onClick={testDb}>
                      Test connection
                    </Btn>
                  ) : (
                    <Btn size="sm" onClick={saveDb}>
                      <Check className="w-3.5 h-3.5" /> Save database
                    </Btn>
                  )}
                </div>
              </div>
            )}
          </Panel>

          <Panel>
            <div className="px-5 py-3 border-b border-[#F1F5F9]/10 text-sm font-bold text-[#F1F5F9]">Added knowledge ({sources.length})</div>
            {sources.length === 0 ? (
              <div className="p-5 text-xs text-[#F1F5F9]/65">Nothing yet. You can still generate: it then answers from general knowledge only.</div>
            ) : (
              <div className="divide-y divide-[#F1F5F9]/10">
                {sources.map((s) => (
                  <div key={s.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {s.source_type === "database" ? <Database className="w-4 h-4 text-[#14B8A6] shrink-0" /> : <FileText className="w-4 h-4 text-[#14B8A6] shrink-0" />}
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#F1F5F9] truncate">{s.source_type === "database" ? `${s.db_label} (${s.db_type})` : s.file_name}</div>
                        <div className="text-[11px] text-[#F1F5F9]/60">
                          {s.status === "INDEXED"
                            ? `Learned · ~${s.token_count.toLocaleString()} tokens`
                            : s.status === "ERROR"
                              ? `Problem: ${s.error_message || "could not read it"}`
                              : "Added · read when you generate"}
                        </div>
                      </div>
                    </div>
                    <button onClick={() => remove(s.id)} className="p-1.5 text-red-500 hover:bg-red-500/10 rounded-lg cursor-pointer" aria-label="Remove">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        {/* ---------- step 2: generate ---------- */}
        <Panel className="lg:col-span-5 p-6 space-y-5 border-[#14B8A6]/60 lg:sticky lg:top-4">
          <div className="text-sm font-bold text-[#F1F5F9]">2. Generate your model</div>
          {!(built && ready) && (
            <>
              <Btn className="w-full" onClick={generate} loading={starting} disabled={running}>
                <Zap className="w-4 h-4" />
                {running ? "Generating…" : job?.status === "FAILED" ? "Try again" : "Generate model"}
              </Btn>
              {!running && (
                <p className="text-xs text-[#F1F5F9]/65">
                  {ready
                    ? "It already works for chat. Generating adds your knowledge and gives you your API key."
                    : "Takes about a minute. You get your API key as soon as it starts."}
                </p>
              )}
            </>
          )}

          {job && running && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#F1F5F9]">Step {job.current_step} of 9</span>
                <span className="font-bold text-[#14B8A6]">{job.progress_percent}%</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-[#F1F5F9]/15 overflow-hidden">
                <div className="h-full bg-[#14B8A6] transition-all duration-300" style={{ width: `${job.progress_percent}%` }} />
              </div>
              <p className="text-xs text-[#F1F5F9]/75">{job.step_label}</p>
            </div>
          )}
          {job?.status === "FAILED" && <p className="text-xs text-red-500">It didn&apos;t work: {job.error_message || "unknown error"}. Check your knowledge, then try again.</p>}

          {revealedKey && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <div className="text-sm font-bold text-[#F1F5F9] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-500" /> Your API key: copy it now
              </div>
              <p className="text-xs text-[#F1F5F9]/75">It&apos;s shown only once. Keep it on your server, never in website code.</p>
              <div className="text-xs text-[#F1F5F9]/75">POST endpoint: <code className="break-all text-[#14B8A6]">{skybeakApi.baseUrl}/skybeak/external/chat</code></div>
              <div className="rounded-lg bg-black/40 border border-[#F1F5F9]/15 p-3 font-mono text-xs break-all text-[#F1F5F9]">{revealedKey}</div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CopyBtn value={revealedKey} label="Copy key" />
                <label className="flex items-center gap-2 text-xs text-[#F1F5F9]/85 cursor-pointer">
                  <input type="checkbox" checked={keySaved} onChange={(e) => setKeySaved(e.target.checked)} className="accent-[#14B8A6] w-4 h-4" />
                  I&apos;ve saved it
                </label>
              </div>
            </div>
          )}

          {ready && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-500 font-bold text-sm">
                <CheckCircle2 className="w-5 h-5" /> {built ? "Your model is ready" : "You can already chat with it"}
              </div>
              <div className="text-sm font-bold text-[#F1F5F9]">{built ? "3. Use it" : "Or use it right now"}</div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <Btn disabled={mustSaveKey} onClick={() => go({ name: "model", modelId, tab: "chat" })}>
                  <MessageSquare className="w-4 h-4" /> Chat with it
                </Btn>
                <Btn variant="secondary" disabled={mustSaveKey} onClick={() => go({ name: "model", modelId, tab: "api" })}>
                  <Code2 className="w-4 h-4" /> Use the API
                </Btn>
              </div>
              {mustSaveKey && <p className="text-[11px] text-[#F1F5F9]/60">Tick &quot;I&apos;ve saved it&quot; first.</p>}
              {built && (
                <Btn variant="ghost" size="sm" className="w-full" onClick={generate} loading={starting}>
                  Added new knowledge? Generate again
                </Btn>
              )}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

// ====================================================================== 3. my model: chat + API keys
function ModelScreen({
  modelId,
  initialTab,
  baseOf,
  go,
  onError,
}: {
  modelId: string;
  initialTab: "chat" | "api";
  baseOf: (id: string) => CatalogModel | undefined;
  go: (s: Screen) => void;
  onError: (m: string) => void;
}) {
  const { model, sources, keys, reload, failed } = useModel(modelId, onError);
  const [tab, setTab] = useState<"chat" | "api">(initialTab);

  if (!model) return failed ? <Panel className="p-5"><Btn onClick={() => void reload()}>Retry loading model</Btn></Panel> : <Loading />;

  return (
    <div className="space-y-6">
      <Panel className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <span className="w-12 h-12 rounded-2xl bg-[#14B8A6]/15 text-[#14B8A6] flex items-center justify-center shrink-0">
            <Bot className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-[#F1F5F9] break-all">{model.name}</h1>
              <StatusBadge status={model.status} />
            </div>
            <div className="text-xs text-[#F1F5F9]/65 mt-0.5">
              {baseOf(model.base_model_id)?.name || model.industry || "General AI"} · {sources.length} knowledge source{sources.length === 1 ? "" : "s"}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex gap-1 p-1 rounded-xl border border-[#F1F5F9]/12">
            {(
              [
                ["chat", "Chat", MessageSquare],
                ["api", "API keys & code", Code2],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={cx(
                  "px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer",
                  tab === id ? "codos-cta-btn bg-[#14B8A6] text-[#0F172A]" : "text-[#F1F5F9]/70 hover:text-[#14B8A6]"
                )}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>
          <Btn size="sm" variant="secondary" onClick={() => go({ name: "build", modelId })}>
            <PlusCircle className="w-3.5 h-3.5" /> Knowledge & generate
          </Btn>
        </div>
      </Panel>

      {model.status !== "READY" && (
        <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-[#F1F5F9]/85 flex flex-wrap items-center justify-between gap-2">
          <span>This model isn&apos;t generated yet, so it doesn&apos;t use your knowledge. Generate it to get the best answers.</span>
          <Btn size="sm" onClick={() => go({ name: "build", modelId })}>
            Generate now
          </Btn>
        </div>
      )}

      {tab === "chat" ? (
        <ChatPanel model={model} hasSources={sources.length > 0} onError={onError} />
      ) : (
        <ApiPanel model={model} keys={keys} reload={reload} onError={onError} />
      )}
    </div>
  );
}

function ChatPanel({ model, hasSources, onError }: { model: ConfiguredModelItem; hasSources: boolean; onError: (m: string) => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [useRag, setUseRag] = useState(true);
  const [typing, setTyping] = useState(false);
  const [retryMessage, setRetryMessage] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    skybeakApi
      .getChatHistory(model.id)
      .then((h: { id: string; role: "user" | "assistant"; content: string; sources_used?: string[]; latency_ms?: number }[]) => {
        if (alive) setMessages(h.map((m) => ({ id: m.id, role: m.role, content: m.content, sources: m.sources_used || [], latencyMs: m.latency_ms })));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [model.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, typing]);

  const sendMessage = async (text: string, isRetry = false) => {
    if (!text || typing) return;
    setInput("");
    setRetryMessage(null);
    if (!isRetry) setMessages((p) => [...p, { id: `u-${Date.now()}`, role: "user", content: text }]);
    setTyping(true);
    try {
      const r = await skybeakApi.chat(model.id, { message: text, use_rag: useRag });
      setMessages((p) => [...p, { id: `a-${Date.now()}`, role: "assistant", content: r.reply, sources: r.sources_used, latencyMs: r.latency_ms }]);
    } catch (err) {
      onError(err instanceof Error ? err.message : "The model didn't answer");
      setRetryMessage(text);
    } finally {
      setTyping(false);
    }
  };

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input.trim());
  };

  return (
    <Panel className="flex flex-col min-h-[520px] max-h-[640px]">
      <div className="px-5 py-3 border-b border-[#F1F5F9]/10 flex items-center justify-between gap-3 flex-wrap">
        <span className="text-sm font-bold text-[#F1F5F9] flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#14B8A6]" /> Chat
        </span>
        {hasSources && (
          <label className="flex items-center gap-2 text-xs text-[#F1F5F9]/80 cursor-pointer">
            <input type="checkbox" checked={useRag} onChange={(e) => setUseRag(e.target.checked)} className="accent-[#14B8A6] w-4 h-4" />
            Answer from my documents &amp; database
          </label>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {messages.length === 0 && (
          <div className="text-center text-sm text-[#F1F5F9]/60 py-12">Ask anything.{hasSources ? " It uses your documents and database to answer." : ""}</div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={cx("flex items-start gap-3", m.role === "user" && "flex-row-reverse")}>
            <div className="w-8 h-8 rounded-xl bg-[#14B8A6]/15 text-[#14B8A6] flex items-center justify-center shrink-0">
              {m.role === "user" ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
            </div>
            <div className="max-w-[80%] p-3.5 rounded-2xl bg-black/40 border border-[#F1F5F9]/12 space-y-2">
              <div className="text-sm whitespace-pre-line text-[#F1F5F9] leading-relaxed">{m.content}</div>
              {m.role === "assistant" && ((m.sources && m.sources.length > 0) || m.latencyMs !== undefined) && (
                <div className="text-[11px] text-[#14B8A6] flex flex-wrap gap-3 pt-1 border-t border-[#F1F5F9]/10">
                  {m.latencyMs !== undefined && <span>{m.latencyMs} ms</span>}
                  {m.sources && m.sources.length > 0 && <span>From: {m.sources.join(", ")}</span>}
                </div>
              )}
            </div>
          </div>
        ))}
        {typing && (
          <div className="text-xs text-[#14B8A6] flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Thinking…
          </div>
        )}
        {retryMessage && <Btn size="sm" variant="secondary" onClick={() => void sendMessage(retryMessage, true)}>Retry</Btn>}
        <div ref={endRef} />
      </div>
      <form onSubmit={send} className="p-4 border-t border-[#F1F5F9]/10 flex gap-3">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={`Ask ${model.name}…`} className={cx(inputCls, "flex-1")} />
        <Btn type="submit" disabled={!input.trim() || typing}>
          Send <Send className="w-4 h-4" />
        </Btn>
      </form>
    </Panel>
  );
}

function ApiPanel({
  model,
  keys,
  reload,
  onError,
}: {
  model: ConfiguredModelItem;
  keys: ApiKeyItem[];
  reload: () => Promise<void>;
  onError: (m: string) => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ApiKeyItem | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await skybeakApi.createApiKey(model.id, name.trim() || "My app");
      setNewKey(r.api_key);
      setName("");
      await reload();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not create the key");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!revoking) return;
    try {
      await skybeakApi.revokeApiKey(model.id, revoking.id);
      setRevoking(null);
      await reload();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not revoke the key");
    }
  };

  const curl = `curl -X POST ${skybeakApi.baseUrl}/skybeak/external/chat \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"message": "What are your opening hours?", "use_rag": true}'`;

  return (
    <div className="grid lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 space-y-4">
        <Panel className="p-5 space-y-4">
          <div className="text-sm font-bold text-[#F1F5F9] flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#14B8A6]" /> Get a new API key
          </div>
          <form onSubmit={create} className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name it, e.g. Mobile app" className={cx(inputCls, "flex-1")} />
            <Btn type="submit" loading={busy}>
              Generate key
            </Btn>
          </form>
          {newKey && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
              <div className="text-xs font-bold text-[#F1F5F9]">Copy it now: it&apos;s shown only once.</div>
              <div className="rounded-lg bg-black/40 border border-[#F1F5F9]/15 p-3 font-mono text-xs break-all text-[#F1F5F9]">{newKey}</div>
              <div className="flex justify-between items-center">
                <CopyBtn value={newKey} label="Copy key" />
                <Btn size="sm" variant="ghost" onClick={() => setNewKey(null)}>
                  Done
                </Btn>
              </div>
            </div>
          )}
        </Panel>

        <Panel>
          <div className="px-5 py-3 border-b border-[#F1F5F9]/10 text-sm font-bold text-[#F1F5F9]">Key history ({keys.length})</div>
          {keys.length === 0 ? (
            <div className="p-5 text-xs text-[#F1F5F9]/65">No keys yet. Generating the model gives you the first one.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-[#F1F5F9]/60 border-b border-[#F1F5F9]/10">
                    <th className="px-5 py-2.5 font-bold">Name</th>
                    <th className="px-5 py-2.5 font-bold">Created</th>
                    <th className="px-5 py-2.5 font-bold">Last used</th>
                    <th className="px-5 py-2.5 font-bold">Status</th>
                    <th className="px-5 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]/10">
                  {keys.map((k) => (
                    <tr key={k.id} className={k.is_active ? "" : "opacity-60"}>
                      <td className="px-5 py-3">
                        <div className="font-bold text-[#F1F5F9]">{k.name}</div>
                        <div className="font-mono text-[11px] text-[#F1F5F9]/60">{k.key_prefix}••••••••</div>
                      </td>
                      <td className="px-5 py-3 text-xs text-[#F1F5F9]/75 whitespace-nowrap">{when(k.created_at)}</td>
                      <td className="px-5 py-3 text-xs text-[#F1F5F9]/75 whitespace-nowrap">{when(k.last_used_at)}</td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className={cx("text-xs font-bold", k.is_active ? "text-emerald-500" : "text-red-500")}>{k.is_active ? "Active" : "Revoked"}</span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {k.is_active && (
                          <Btn size="sm" variant="danger" onClick={() => setRevoking(k)}>
                            Revoke
                          </Btn>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="lg:col-span-5 space-y-4">
        <Panel className="p-5 space-y-3">
          <div className="text-sm font-bold text-[#F1F5F9]">Call it from your app</div>
          <p className="text-xs text-[#F1F5F9]/70">Send a message with your key. Use it from your server, never from website code.</p>
          <div className="rounded-xl border border-[#F1F5F9]/12 bg-[#020617] overflow-hidden">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#94A3B8]">curl</span>
              <CopyBtn value={curl} />
            </div>
            <pre className="p-4 text-xs leading-relaxed overflow-x-auto text-[#E2E8F0] font-mono whitespace-pre">{curl}</pre>
          </div>
        </Panel>
        <Panel className="p-5 space-y-3">
          <div className="text-sm font-bold text-[#F1F5F9]">Download the knowledge base</div>
          <p className="text-xs text-[#F1F5F9]/70">Everything the model learned from your documents and database, as one .jsonl file.</p>
          <a
            href={`${skybeakApi.baseUrl}/skybeak/models/${model.id}/knowledge-base/export`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#F1F5F9]/15 text-xs font-bold text-[#F1F5F9] hover:border-[#14B8A6]/60 hover:text-[#14B8A6]"
          >
            <Download className="w-3.5 h-3.5" /> Download (.jsonl)
          </a>
        </Panel>
      </div>

      {revoking && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setRevoking(null)}>
          <div
            className="w-full max-w-md rounded-2xl glass-panel bg-[#0F172A] border border-[#F1F5F9]/15 p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <h2 className="text-lg font-bold text-[#F1F5F9]">Revoke &quot;{revoking.name}&quot;?</h2>
            <p className="text-sm text-[#F1F5F9]/75">Apps using this key stop working immediately. This can&apos;t be undone.</p>
            <div className="flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => setRevoking(null)}>
                Cancel
              </Btn>
              <Btn variant="danger" onClick={revoke}>
                Yes, revoke
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ====================================================================== usage
function UsageScreen({ models, onError }: { models: ConfiguredModelItem[]; onError: (m: string) => void }) {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof skybeakApi.getAnalytics>> | null>(null);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [modelId, setModelId] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    skybeakApi.getAnalytics().then(setStats);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await skybeakApi.submitCustomRequest({ configured_model_id: modelId || undefined, title, details });
      setTitle("");
      setDetails("");
      setSent(true);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send the request");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#F1F5F9]">Usage</h1>
        <p className="text-sm text-[#F1F5F9]/70 mt-1">How much your models were used, in chat here and through the API.</p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {(
          [
            ["All requests", stats?.total_requests],
            ["From chat here", stats?.web_chat_requests],
            ["From your apps (API)", stats?.external_api_requests],
            ["Tokens used", stats?.total_tokens?.toLocaleString()],
          ] as const
        ).map(([label, value]) => (
          <Panel key={label} className="p-5">
            <div className="text-xs text-[#F1F5F9]/65">{label}</div>
            {stats === null ? (
              <span className="codos-skel h-8 w-20 mt-2" aria-hidden="true" />
            ) : (
              <div className="text-2xl font-bold text-[#14B8A6] mt-1">{value}</div>
            )}
          </Panel>
        ))}
      </div>
      <p className="text-xs text-[#F1F5F9]/60">
        Average answer time:{" "}
        {stats ? (
          `${stats.avg_latency_ms} ms`
        ) : (
          <span className="codos-skel inline-block h-3.5 w-16 align-middle" aria-hidden="true" />
        )}
      </p>

      <Panel className="p-6 space-y-4 max-w-2xl">
        <div>
          <h2 className="text-base font-bold text-[#F1F5F9]">Need something custom?</h2>
          <p className="text-xs text-[#F1F5F9]/70 mt-1">Special training, a connector for your system, or a dedicated setup. Tell the Via Codos team.</p>
        </div>
        {sent ? (
          <div className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-sm text-[#F1F5F9] flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Request sent. The team will contact you.
            </span>
            <button onClick={() => setSent(false)} className="text-xs underline cursor-pointer">
              Send another
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What do you need? e.g. Connect our SAP system" className={inputCls} required />
            <textarea rows={4} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="A few details" className={inputCls} required />
            {models.length > 0 && (
              <select value={modelId} onChange={(e) => setModelId(e.target.value)} className={cx(inputCls, "bg-[#0F172A]")}>
                <option className="bg-[#0B1120] text-slate-100" value="">
                  Not about one model
                </option>
                {models.map((m) => (
                  <option className="bg-[#0B1120] text-slate-100" key={m.id} value={m.id}>
                    About: {m.name}
                  </option>
                ))}
              </select>
            )}
            <Btn type="submit" loading={busy}>
              Send request
            </Btn>
          </form>
        )}
      </Panel>
    </div>
  );
}
