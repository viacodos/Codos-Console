"use client";

// Thumbs Up API section of Codos Console.
// Independent from Call Colleague and Sky Beak: own backend (thumbsup-api/), own accounts.
//
// One simple path for everyone:
//   Services  →  a service (what it does + prices)  →  1. Get API key  →  2. Choose plan & pay  →  3. Start using
// plus "My API keys" and "Payments" history pages, always one click away in the header.
// Every screen has ONE parent. "Back" and the breadcrumb always go one level up, never somewhere unexpected.

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CreditCard,
  FileSpreadsheet,
  FolderOpen,
  Globe,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  MailCheck,
  Receipt,
  Server,
  ServerCrash,
  ShieldAlert,
  Sparkles,
  Wrench,
} from "lucide-react";
import {
  THUMBSUP_API_URL,
  TuError,
  TuKey,
  TuPayment,
  TuPlan,
  TuPlanId,
  TuProduct,
  TuSubscription,
  TuUser,
  formatDateTime,
  money,
  timeAgo,
  tuFetch,
} from "./api";
import { useTuData } from "./hooks";
import { AuthPanel } from "./AuthPanel";
import { ProductTools } from "./ProductTools";
import {
  Button,
  Card,
  CodeBlock,
  CopyButton,
  EmptyState,
  Field,
  Input,
  Modal,
  Notice,
  Spinner,
  TabBar,
  Tag,
  ToastProvider,
  cx,
  errorText,
  useToast,
} from "./ui";

export type TuView = "guide" | "overview" | "keys" | "templates" | "send" | "logs" | "domains" | "webhooks" | "docs";

// ====================================================================== services
const PRODUCTS: Record<
  TuProduct,
  { name: string; short: string; icon: typeof Mail; tagline: string; about: string; points: string[] }
> = {
  email: {
    name: "ThumbsUp Email",
    short: "Email",
    icon: Mail,
    tagline: "Send emails from your website or app",
    about:
      "Send emails without running a mail server. Use it for website contact forms and sign-up forms, or let your app send welcome emails, receipts and password resets.",
    points: [
      "Contact and sign-up forms on any website",
      "Welcome emails, receipts and password resets from your app",
      "Ready-made templates, delivery logs and bounce reports",
      "Send from your own company domain",
    ],
  },
  drive: {
    name: "ThumbsUp Drive Assets",
    short: "Drive Assets",
    icon: FolderOpen,
    tagline: "Show Google Drive files on a website",
    about:
      "Keep website pictures, videos and documents in a Google Drive folder. The website shows them from links that never change. Replace a file in Drive and the website updates by itself.",
    points: [
      "Pictures, videos and documents straight from Drive",
      "Links that never change",
      "Replace a file in Drive, the website updates by itself",
      "Fast downloads, even for large files",
    ],
  },
  sheets: {
    name: "ThumbsUp Sheets",
    short: "Sheets",
    icon: FileSpreadsheet,
    tagline: "Use a Google Sheet as a database",
    about:
      "Your website or app saves rows into a Google Sheet, reads them, changes and deletes them. Everyone in the team can open the sheet and see the data.",
    points: [
      "Save, read, change and delete rows from your app",
      "Your team sees the data live in Google Sheets",
      "Add or remove columns, the API follows",
      "Works with your own Google account",
    ],
  },
};
const PRODUCT_IDS: TuProduct[] = ["email", "drive", "sheets"];
const FILTER_TABS = [
  { id: "all", label: "All" },
  { id: "email", label: "Email" },
  { id: "drive", label: "Drive Assets" },
  { id: "sheets", label: "Sheets" },
] as const;

// ====================================================================== navigation
type Screen =
  | { name: "home" }
  | { name: "service"; product: TuProduct }
  | { name: "key"; product: TuProduct }
  | { name: "plan"; product: TuProduct; plan?: TuPlanId }
  | { name: "tools"; product: TuProduct }
  | { name: "keys" }
  | { name: "payments" };

const HOME: Screen = { name: "home" };
const needsAccount = (s: Screen) => s.name !== "home" && s.name !== "service";

function parentOf(s: Screen): Screen | null {
  switch (s.name) {
    case "home":
      return null;
    case "service":
    case "keys":
    case "payments":
      return HOME;
    default:
      return { name: "service", product: s.product };
  }
}

function labelOf(s: Screen): string {
  switch (s.name) {
    case "home":
      return "Services";
    case "service":
      return PRODUCTS[s.product].short;
    case "key":
      return "Get API key";
    case "plan":
      return "Choose plan & pay";
    case "tools":
      return "Tools";
    case "keys":
      return "My API keys";
    case "payments":
      return "Payments";
  }
}

function trail(s: Screen): Screen[] {
  const out: Screen[] = [];
  for (let cur: Screen | null = s; cur; cur = parentOf(cur)) out.unshift(cur);
  return out;
}

type Phase = "loading" | "offline" | "guest" | "ready";

// ====================================================================== hub
export function ThumbsUpEmailWorkspace() {
  return (
    <ToastProvider>
      <Hub />
    </ToastProvider>
  );
}

function Hub() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [user, setUser] = useState<TuUser | null>(null);
  const [retry, setRetry] = useState(0);
  // Back from "Sign in with Google" (Sheets): open the Sheets tools straight away
  const [screen, setScreen] = useState<Screen>(() => {
    if (typeof window === "undefined") return HOME;
    const p = new URLSearchParams(window.location.search);
    return p.has("tu_sheets") || p.has("tu_sheets_error") ? { name: "tools", product: "sheets" } : HOME;
  });
  const topRef = useRef<HTMLDivElement>(null);
  // "Sign in" button → open the form on the Log in tab; other routes (Get API key, pay) start on Create account
  const [wantsLogin, setWantsLogin] = useState(false);

  const plans = useTuData<{ mode: string; data: Record<TuProduct, TuPlan[]> }>(phase === "offline" ? null : "/dashboard/billing/plans");
  const subs = useTuData<{ data: TuSubscription[] }>(user ? "/dashboard/billing/subscriptions" : null);
  const keys = useTuData<{ data: TuKey[] }>(user ? "/dashboard/keys?include_revoked=true" : null);

  useEffect(() => {
    let alive = true;
    tuFetch<{ user: TuUser }>("/dashboard/auth/me")
      .then((r) => {
        if (!alive) return;
        setUser(r.user);
        setPhase("ready");
      })
      .catch((err: TuError) => {
        if (!alive) return;
        setPhase(err.code === "server_offline" ? "offline" : "guest");
      });
    return () => {
      alive = false;
    };
  }, [retry]);

  const go = (s: Screen) => {
    setWantsLogin(false);
    setScreen(s);
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const logout = async () => {
    await tuFetch("/dashboard/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    setPhase("guest");
    setScreen(HOME);
  };

  if (phase === "loading") return <Spinner label="Opening Thumbs Up API…" />;
  if (phase === "offline")
    return (
      <OfflineCard
        onRetry={() => {
          setPhase("loading");
          setRetry((n) => n + 1);
        }}
      />
    );

  const subOf = (p: TuProduct): TuSubscription | undefined => subs.data?.data.find((s) => s.product === p);
  const activeKeys = (p: TuProduct) => (keys.data?.data || []).filter((k) => !k.revoked && (k.product === p || !k.product));
  const plansOf = (p: TuProduct) => plans.data?.data[p] || [];
  const demo = plans.data?.mode === "demo";
  const parent = parentOf(screen);
  const signedIn = phase === "ready" && !!user;

  return (
    <div ref={topRef} className="space-y-6 animate-in fade-in duration-200 scroll-mt-24">
      {/* -------- header: where am I + always-there links -------- */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <nav aria-label="Breadcrumb" className="flex items-center flex-wrap gap-1 text-xs font-semibold">
            <span className="text-[#14B8A6] font-bold tracking-wider mr-1">THUMBS UP API</span>
            {trail(screen).map((s, i, arr) => (
              <React.Fragment key={i}>
                <ChevronRight className="w-3.5 h-3.5 text-[#F1F5F9]/40" />
                {i === arr.length - 1 ? (
                  <span className="text-[#F1F5F9]">{labelOf(s)}</span>
                ) : (
                  <button onClick={() => go(s)} className="text-[#F1F5F9]/65 hover:text-[#14B8A6] cursor-pointer">
                    {labelOf(s)}
                  </button>
                )}
              </React.Fragment>
            ))}
          </nav>
          {parent && (
            <button
              onClick={() => go(parent)}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#F1F5F9]/80 hover:text-[#14B8A6] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" /> Back to {labelOf(parent)}
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant={screen.name === "keys" ? "primary" : "secondary"} size="sm" onClick={() => go({ name: "keys" })}>
            <KeyRound className="w-3.5 h-3.5" /> My API keys
          </Button>
          <Button variant={screen.name === "payments" ? "primary" : "secondary"} size="sm" onClick={() => go({ name: "payments" })}>
            <Receipt className="w-3.5 h-3.5" /> Payments
          </Button>
          {signedIn && user ? (
            <>
              <div className="text-right hidden sm:block pl-2">
                <div className="text-xs font-bold text-[#F1F5F9]">{user.name}</div>
                <div className="text-[11px] text-[#F1F5F9]/60">{user.email}</div>
              </div>
              <Button variant="ghost" size="sm" onClick={logout}>
                <LogOut className="w-3.5 h-3.5" /> Log out
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              onClick={() => {
                go({ name: "keys" });
                setWantsLogin(true);
              }}
            >
              <LogIn className="w-3.5 h-3.5" /> Sign in
            </Button>
          )}
        </div>
      </div>

      {signedIn && user && !user.email_verified && <VerifyBanner user={user} onVerified={setUser} />}

      {/* -------- screens -------- */}
      {needsAccount(screen) && !(signedIn && user) ? (
        <div className="space-y-4 max-w-md mx-auto">
          <Notice tone="info" title="Sign in to continue">
            Make a free account or sign in. You&apos;ll come straight back to <b>{labelOf(screen)}</b>.
          </Notice>
          <AuthPanel
            key={wantsLogin ? "login" : "register"}
            compact
            initialMode={wantsLogin ? "login" : "register"}
            onAuthed={(u) => {
              setUser(u);
              setPhase("ready");
            }}
          />
        </div>
      ) : screen.name === "home" ? (
        <HomeScreen go={go} plansOf={plansOf} subOf={subOf} keysFor={(p) => activeKeys(p).length} signedIn={signedIn} />
      ) : screen.name === "service" ? (
        <ServiceScreen
          product={screen.product}
          go={go}
          plans={plansOf(screen.product)}
          demo={demo}
          sub={subOf(screen.product)}
          keyCount={activeKeys(screen.product).length}
          signedIn={signedIn}
        />
      ) : screen.name === "key" ? (
        <KeyScreen key={screen.product} product={screen.product} go={go} onCreated={keys.reload} />
      ) : screen.name === "plan" ? (
        <PlanScreen
          key={`${screen.product}-${screen.plan || ""}`}
          product={screen.product}
          initialPlan={screen.plan}
          plans={plansOf(screen.product)}
          demo={demo}
          sub={subOf(screen.product)}
          go={go}
          onPaid={subs.reload}
        />
      ) : screen.name === "tools" ? (
        <ProductTools product={screen.product} user={user!} />
      ) : screen.name === "keys" ? (
        <KeysHistory keys={keys.data?.data} error={keys.error} reload={keys.reload} go={go} />
      ) : (
        <PaymentsHistory subs={subs.data?.data} go={go} />
      )}
    </div>
  );
}

// ====================================================================== shared bits
function ProductIcon({ product, size = "md" }: { product: TuProduct; size?: "md" | "lg" }) {
  const Icon = PRODUCTS[product].icon;
  return (
    <div
      className={cx(
        "rounded-2xl bg-[#14B8A6]/15 text-[#14B8A6] flex items-center justify-center shrink-0",
        size === "lg" ? "w-14 h-14" : "w-11 h-11"
      )}
    >
      <Icon className={size === "lg" ? "w-7 h-7" : "w-5 h-5"} />
    </div>
  );
}

function StepBar({ step, product }: { step: 1 | 2 | 3; product: TuProduct }) {
  const steps = ["Get API key", "Choose plan & pay", "Start using"];
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs font-bold text-[#F1F5F9]/60 mr-1">{PRODUCTS[product].short}:</span>
      {steps.map((label, i) => {
        const n = i + 1;
        const done = n < step;
        const now = n === step;
        return (
          <React.Fragment key={label}>
            {i > 0 && <span className="w-6 h-px bg-[#F1F5F9]/15" />}
            <span
              className={cx(
                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border",
                now
                  ? "border-[#14B8A6] bg-[#14B8A6]/15 text-[#14B8A6]"
                  : done
                    ? "border-emerald-500/40 text-emerald-500"
                    : "border-[#F1F5F9]/12 text-[#F1F5F9]/60"
              )}
            >
              {done ? <Check className="w-3 h-3" /> : <span>{n}</span>}
              {label}
            </span>
          </React.Fragment>
        );
      })}
    </div>
  );
}

function DemoNote() {
  return (
    <Notice tone="info" title="Demo prices">
      These prices are examples for testing. Paying here is a demo: no card is needed and no real money is taken.
    </Notice>
  );
}

function PriceCard({
  plan,
  current,
  selected,
  popular,
  action,
}: {
  plan: TuPlan;
  current: boolean;
  selected?: boolean;
  popular?: boolean;
  action: React.ReactNode;
}) {
  return (
    <Card className={cx("p-5 flex flex-col gap-4", selected ? "border-2 border-[#14B8A6]" : popular ? "border-[#14B8A6]/60" : "")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-[#F1F5F9]">{plan.name}</span>
        {current ? <Tag tone="teal">Your plan</Tag> : popular ? <Tag tone="violet">Most popular</Tag> : null}
      </div>
      <div className="flex items-end gap-1">
        <span className="text-3xl font-bold text-[#F1F5F9]">{money(plan.price_cents, plan.currency)}</span>
        <span className="text-xs text-[#F1F5F9]/60 mb-1.5">/ month</span>
      </div>
      <ul className="space-y-2 flex-1">
        {plan.features.map((f) => (
          <li key={f} className="flex items-start gap-2 text-xs text-[#F1F5F9]/80">
            <Check className="w-3.5 h-3.5 text-[#14B8A6] mt-0.5 shrink-0" />
            {f}
          </li>
        ))}
      </ul>
      {action}
    </Card>
  );
}

function Row({ label, value, strong, mono }: { label: string; value: string; strong?: boolean; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-[#F1F5F9]/65">{label}</span>
      <span className={cx("text-right text-[#F1F5F9] break-all", strong && "font-bold", mono && "font-mono text-xs")}>{value}</span>
    </div>
  );
}

// ====================================================================== 1. services
function HomeScreen({
  go,
  plansOf,
  subOf,
  keysFor,
  signedIn,
}: {
  go: (s: Screen) => void;
  plansOf: (p: TuProduct) => TuPlan[];
  subOf: (p: TuProduct) => TuSubscription | undefined;
  keysFor: (p: TuProduct) => number;
  signedIn: boolean;
}) {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-[#F1F5F9]">Pick a service</h1>
        <p className="text-sm text-[#F1F5F9]/70 mt-1 max-w-2xl">
          Open a service to see what it does and what it costs. Then get your API key, choose a plan, and start.
        </p>
      </div>

      <div className="grid md:grid-cols-3 gap-5">
        {PRODUCT_IDS.map((p) => {
          const info = PRODUCTS[p];
          const paid = plansOf(p).filter((x) => x.price_cents > 0);
          const from = paid.length ? Math.min(...paid.map((x) => x.price_cents)) : null;
          const planName = plansOf(p).find((x) => x.id === (subOf(p)?.plan || "free"))?.name;
          const n = keysFor(p);
          return (
            <button
              key={p}
              onClick={() => go({ name: "service", product: p })}
              className="text-left rounded-2xl glass-panel border border-[#F1F5F9]/12 hover:border-[#14B8A6] p-6 flex flex-col gap-4 transition-colors cursor-pointer group"
            >
              <ProductIcon product={p} />
              <div className="space-y-1.5 flex-1">
                <h2 className="text-lg font-bold text-[#F1F5F9]">{info.short}</h2>
                <p className="text-sm text-[#F1F5F9]/75">{info.tagline}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Tag tone="slate">Free plan available</Tag>
                {from !== null && <Tag tone="slate">Paid from {money(from)}/mo</Tag>}
                {signedIn && planName && <Tag tone="teal">Your plan: {planName}</Tag>}
                {signedIn && n > 0 && <Tag tone="violet">{n} active key{n > 1 ? "s" : ""}</Tag>}
              </div>
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#14B8A6]">
                See details and prices <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </span>
            </button>
          );
        })}
      </div>

      <Card className="p-6">
        <h3 className="text-sm font-bold text-[#F1F5F9] mb-4">How it works</h3>
        <ol className="grid sm:grid-cols-4 gap-4">
          {[
            ["Pick a service", "Read what it does and see the prices."],
            ["Get your API key", "One click. Copy it and keep it safe."],
            ["Choose a plan", "Start free, upgrade any time."],
            ["Start using it", "Step-by-step guide and tools inside."],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className="w-7 h-7 rounded-full bg-[#14B8A6] text-[#0F172A] text-xs font-bold flex items-center justify-center shrink-0">
                {i + 1}
              </span>
              <span>
                <span className="block text-sm font-bold text-[#F1F5F9]">{t}</span>
                <span className="block text-xs text-[#F1F5F9]/65 mt-0.5">{d}</span>
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

// ====================================================================== 2. one service
function ServiceScreen({
  product,
  go,
  plans,
  demo,
  sub,
  keyCount,
  signedIn,
}: {
  product: TuProduct;
  go: (s: Screen) => void;
  plans: TuPlan[];
  demo: boolean;
  sub?: TuSubscription;
  keyCount: number;
  signedIn: boolean;
}) {
  const info = PRODUCTS[product];
  const currentPlan = signedIn ? sub?.plan || "free" : null;
  const currentName = plans.find((p) => p.id === currentPlan)?.name;
  const hasKey = signedIn && keyCount > 0;

  const steps = [
    {
      title: "Get your API key",
      text: hasKey ? `You have ${keyCount} active key${keyCount > 1 ? "s" : ""}.` : "Your app uses this key to talk to ThumbsUp.",
      done: hasKey,
      button: (
        <Button size="sm" variant={hasKey ? "secondary" : "primary"} onClick={() => go({ name: "key", product })}>
          <KeyRound className="w-3.5 h-3.5" /> {hasKey ? "Get another key" : "Get API key"}
        </Button>
      ),
    },
    {
      title: "Choose a plan & pay",
      text: currentName ? `Current plan: ${currentName}.` : "Start on Free, upgrade when you need more.",
      done: !!currentPlan && currentPlan !== "free",
      button: (
        <Button size="sm" variant={hasKey ? "primary" : "secondary"} onClick={() => go({ name: "plan", product })}>
          <CreditCard className="w-3.5 h-3.5" /> Choose plan
        </Button>
      ),
    },
    {
      title: "Start using it",
      text: "Step-by-step guide, code you can copy, and all the tools.",
      done: false,
      button: (
        <Button size="sm" variant="secondary" onClick={() => go({ name: "tools", product })}>
          <Wrench className="w-3.5 h-3.5" /> Open {info.short} tools
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-8">
      <div className="grid lg:grid-cols-5 gap-6 items-start">
        <Card className="lg:col-span-3 p-7 space-y-5">
          <div className="flex items-center gap-4">
            <ProductIcon product={product} size="lg" />
            <div>
              <h1 className="text-2xl font-bold text-[#F1F5F9]">{info.name}</h1>
              <p className="text-sm text-[#14B8A6] font-semibold">{info.tagline}</p>
            </div>
          </div>
          <p className="text-sm text-[#F1F5F9]/80 leading-relaxed">{info.about}</p>
          <ul className="grid sm:grid-cols-2 gap-3">
            {info.points.map((pt) => (
              <li key={pt} className="flex items-start gap-2 text-sm text-[#F1F5F9]/85">
                <span className="w-5 h-5 rounded-full bg-[#14B8A6]/15 text-[#14B8A6] flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3 h-3" />
                </span>
                {pt}
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-2 p-6 space-y-4 border-[#14B8A6]/60">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#14B8A6]" />
            <h2 className="text-base font-bold text-[#F1F5F9]">Get started in 3 steps</h2>
          </div>
          <ol className="space-y-3">
            {steps.map((s, i) => (
              <li key={s.title} className="rounded-xl border border-[#F1F5F9]/12 p-4 space-y-3">
                <div className="flex gap-3">
                  <span
                    className={cx(
                      "w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center shrink-0",
                      s.done ? "bg-emerald-500/15 text-emerald-500" : "bg-[#14B8A6] text-[#0F172A]"
                    )}
                  >
                    {s.done ? <Check className="w-3.5 h-3.5" /> : i + 1}
                  </span>
                  <div>
                    <div className="text-sm font-bold text-[#F1F5F9]">{s.title}</div>
                    <div className="text-xs text-[#F1F5F9]/65 mt-0.5">{s.text}</div>
                  </div>
                </div>
                <div className="pl-10">{s.button}</div>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-[#F1F5F9]">Prices</h2>
          <p className="text-sm text-[#F1F5F9]/70 mt-1">Monthly plans for {info.short}. Change or cancel any time.</p>
        </div>
        {plans.length === 0 ? (
          <Spinner label="Loading prices…" />
        ) : (
          <div className="grid md:grid-cols-3 gap-4">
            {plans.map((p) => (
              <PriceCard
                key={p.id}
                plan={p}
                current={currentPlan === p.id}
                popular={p.id === "starter"}
                action={
                  currentPlan === p.id ? (
                    <Button variant="secondary" disabled className="w-full">
                      Your current plan
                    </Button>
                  ) : (
                    <Button
                      variant={p.id === "starter" ? "primary" : "secondary"}
                      className="w-full"
                      onClick={() => go({ name: "plan", product, plan: p.id })}
                    >
                      {p.price_cents ? `Choose ${p.name}` : "Use Free plan"}
                    </Button>
                  )
                }
              />
            ))}
          </div>
        )}
        {demo && <DemoNote />}
      </div>
    </div>
  );
}

// ====================================================================== 3. get a key
function KeyScreen({ product, go, onCreated }: { product: TuProduct; go: (s: Screen) => void; onCreated: () => void }) {
  const info = PRODUCTS[product];
  const [kind, setKind] = useState<"secret" | "public" | null>(null);
  const [name, setName] = useState("");
  const [origins, setOrigins] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<TuKey | null>(null);
  const [saved, setSaved] = useState(false);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await tuFetch<{ data: TuKey }>("/dashboard/keys", {
        json: {
          name: name.trim() || `${info.short} · ${kind === "secret" ? "server" : "website"}`,
          kind,
          product,
          allowed_origins: origins.split(/[\s,]+/).filter(Boolean),
        },
      });
      setCreated(res.data);
      onCreated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const canLeave = !created || created.kind === "public" || saved;

  return (
    <div className="max-w-3xl space-y-6">
      <StepBar step={1} product={product} />
      <div>
        <h1 className="text-2xl font-bold text-[#F1F5F9]">Get your {info.short} API key</h1>
        <p className="text-sm text-[#F1F5F9]/70 mt-1">Your app or website sends this key with every request, so ThumbsUp knows it&apos;s you.</p>
      </div>

      {!created && !kind && (
        <div className="space-y-3">
          <p className="text-sm font-bold text-[#F1F5F9]">Where will you use the key?</p>
          <div className="grid sm:grid-cols-2 gap-4">
            {[
              {
                id: "public" as const,
                icon: Globe,
                title: "On a website",
                text: "Goes into your website's HTML or JavaScript. It only works on the websites you list, so a copied key is useless.",
                tag: "Public key",
              },
              {
                id: "secret" as const,
                icon: Server,
                title: "On a server or backend app",
                text: "Stays on your server, for example in an environment variable. Never put it in website code.",
                tag: "Secret key",
              },
            ].map((o) => (
              <button
                key={o.id}
                onClick={() => setKind(o.id)}
                className="text-left rounded-2xl glass-panel border border-[#F1F5F9]/12 hover:border-[#14B8A6] p-5 flex flex-col gap-3 transition-colors cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl bg-[#14B8A6]/15 text-[#14B8A6] flex items-center justify-center">
                  <o.icon className="w-5 h-5" />
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#F1F5F9]">{o.title}</span>
                  <Tag tone={o.id === "secret" ? "violet" : "teal"}>{o.tag}</Tag>
                </span>
                <span className="text-xs text-[#F1F5F9]/65 leading-relaxed">{o.text}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-[#F1F5F9]/60">Not sure? If your app has its own server, choose the secret key.</p>
        </div>
      )}

      {!created && kind && (
        <Card className="p-6">
          <form onSubmit={create} className="space-y-4">
            <Tag tone={kind === "secret" ? "violet" : "teal"}>{kind === "secret" ? "Secret key · server" : "Public key · website"}</Tag>
            <Field label="Give it a name" optional help="Just for you, so you remember where it's used.">
              <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "secret" ? "e.g. Shop backend" : "e.g. Company website"} />
            </Field>
            {kind === "public" && (
              <Field label="Which websites may use it?" help="Separate several with commas. Other websites are blocked, even if they copy the key.">
                <Input value={origins} onChange={(e) => setOrigins(e.target.value)} placeholder="https://mywebsite.com, http://localhost:5500" required />
              </Field>
            )}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-between gap-2">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>
                <ArrowLeft className="w-4 h-4" /> Change key type
              </Button>
              <Button type="submit" loading={busy}>
                <KeyRound className="w-4 h-4" /> Generate key
              </Button>
            </div>
          </form>
        </Card>
      )}

      {created && (
        <Card className="p-6 space-y-5">
          {created.kind === "secret" ? (
            <Notice tone="warning" title="Copy your key now">
              For your safety we show the full secret key only this once. Save it somewhere safe, such as your server&apos;s environment variables.
            </Notice>
          ) : (
            <Notice tone="success" title="Your key is ready">
              Paste it into your website code. It only works on the websites you listed. You can copy it again any time from My API keys.
            </Notice>
          )}
          <div className="rounded-xl border border-[#14B8A6]/60 bg-black/40 p-4 font-mono text-sm break-all text-[#F1F5F9]">{created.key}</div>
          <div className="flex flex-wrap gap-3 justify-between items-center">
            <CopyButton value={created.key || ""} label="Copy key" size="md" />
            {created.kind === "secret" && (
              <label className="flex items-center gap-2 text-sm text-[#F1F5F9]/85 cursor-pointer">
                <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="accent-[#14B8A6] w-4 h-4" />
                I&apos;ve copied and saved my key
              </label>
            )}
          </div>
          {created.kind === "secret" && (
            <p className="text-[11px] text-[#F1F5F9]/60 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5" /> Lost it later? Revoke it in My API keys and make a new one.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-[#F1F5F9]/10">
            <Button variant="ghost" disabled={!canLeave} onClick={() => go({ name: "service", product })}>
              Back to {info.short}
            </Button>
            <Button disabled={!canLeave} onClick={() => go({ name: "plan", product })}>
              Next: choose a plan <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

// ====================================================================== 4. plan & pay
function PlanScreen({
  product,
  initialPlan,
  plans,
  demo,
  sub,
  go,
  onPaid,
}: {
  product: TuProduct;
  initialPlan?: TuPlanId;
  plans: TuPlan[];
  demo: boolean;
  sub?: TuSubscription;
  go: (s: Screen) => void;
  onPaid: () => void;
}) {
  const info = PRODUCTS[product];
  const current = sub?.plan || "free";
  const [choice, setChoice] = useState<TuPlanId | null>(initialPlan && initialPlan !== current ? initialPlan : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ plan: TuPlan; payment: TuPayment | null } | null>(null);
  const selected = plans.find((p) => p.id === choice && p.id !== current) || null;

  const pay = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const r = await tuFetch<{ payment: TuPayment | null }>("/dashboard/billing/checkout", { json: { product, plan: selected.id } });
      setDone({ plan: selected, payment: r.payment });
      onPaid();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="max-w-2xl space-y-6">
        <StepBar step={3} product={product} />
        <Card className="p-7 space-y-5 text-center">
          <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
            <Check className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[#F1F5F9]">{done.payment ? "Payment complete" : "Plan changed"}</h1>
            <p className="text-sm text-[#F1F5F9]/70 mt-1">
              {info.short} is now on the <b>{done.plan.name}</b> plan.
            </p>
          </div>
          {done.payment && (
            <div className="rounded-xl border border-[#F1F5F9]/12 p-4 text-left text-sm space-y-2">
              <Row label="Paid" value={money(done.payment.amount_cents, done.payment.currency)} strong />
              <Row label="For" value={done.payment.description} />
              <Row label="Date" value={formatDateTime(done.payment.created_at)} />
              <Row label="Receipt no." value={done.payment.id} mono />
              {done.payment.method === "demo" && <Row label="Method" value="Demo payment (no money taken)" />}
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="secondary" onClick={() => go({ name: "payments" })}>
              <Receipt className="w-4 h-4" /> See payment history
            </Button>
            <Button onClick={() => go({ name: "tools", product })}>
              Start using {info.short} <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <StepBar step={2} product={product} />
      <div>
        <h1 className="text-2xl font-bold text-[#F1F5F9]">Choose a plan for {info.short}</h1>
        <p className="text-sm text-[#F1F5F9]/70 mt-1">Select a plan, check the summary, then pay.</p>
      </div>
      {plans.length === 0 ? (
        <Spinner label="Loading prices…" />
      ) : (
        <div className="grid lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2 grid md:grid-cols-3 gap-4">
            {plans.map((p) => (
              <PriceCard
                key={p.id}
                plan={p}
                current={current === p.id}
                selected={choice === p.id}
                action={
                  current === p.id ? (
                    <Button variant="secondary" disabled className="w-full">
                      Current plan
                    </Button>
                  ) : (
                    <Button variant={choice === p.id ? "primary" : "secondary"} className="w-full" onClick={() => setChoice(p.id)}>
                      {choice === p.id ? (
                        <>
                          <Check className="w-4 h-4" /> Selected
                        </>
                      ) : (
                        "Select"
                      )}
                    </Button>
                  )
                }
              />
            ))}
          </div>

          <Card className="p-6 space-y-4 lg:sticky lg:top-4">
            <h2 className="text-base font-bold text-[#F1F5F9]">Summary</h2>
            {!selected ? (
              <p className="text-sm text-[#F1F5F9]/65">Select a plan to see what you pay.</p>
            ) : (
              <>
                <div className="space-y-2 text-sm">
                  <Row label="Service" value={info.name} />
                  <Row label="New plan" value={`${selected.name} · monthly`} />
                  <Row label="Current plan" value={plans.find((p) => p.id === current)?.name || "Free"} />
                </div>
                <div className="flex items-center justify-between border-t border-[#F1F5F9]/10 pt-3">
                  <span className="text-sm font-bold text-[#F1F5F9]">Pay today</span>
                  <span className="text-2xl font-bold text-[#F1F5F9]">{money(selected.price_cents, selected.currency)}</span>
                </div>
                {selected.price_cents > 0 && <p className="text-[11px] text-[#F1F5F9]/60">Renews every month. Change or cancel any time.</p>}
                {error && <Notice tone="error">{error}</Notice>}
                <Button className="w-full" loading={busy} onClick={pay}>
                  <CreditCard className="w-4 h-4" />
                  {selected.price_cents ? `Pay ${money(selected.price_cents, selected.currency)}${demo ? " (demo)" : ""}` : "Switch to Free"}
                </Button>
              </>
            )}
            {demo && (
              <p className="text-[11px] text-[#F1F5F9]/60 leading-relaxed">
                Demo checkout: no card needed and no real money is taken. Real payments come later.
              </p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

// ====================================================================== history: keys
function KeysHistory({
  keys,
  error,
  reload,
  go,
}: {
  keys?: TuKey[];
  error: string | null;
  reload: () => void;
  go: (s: Screen) => void;
}) {
  const toast = useToast();
  const [filter, setFilter] = useState<"all" | TuProduct>("all");
  const [revoking, setRevoking] = useState<TuKey | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = (keys || []).filter((k) => filter === "all" || k.product === filter);

  const revoke = async () => {
    if (!revoking) return;
    setBusy(true);
    try {
      await tuFetch(`/dashboard/keys/${revoking.id}`, { method: "DELETE" });
      toast("success", `"${revoking.name}" was revoked. It stops working immediately.`);
      setRevoking(null);
      reload();
    } catch (e) {
      toast("error", errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#F1F5F9]">My API keys</h1>
          <p className="text-sm text-[#F1F5F9]/70 mt-1">Every key you made, newest first. Revoked keys stay here as history.</p>
        </div>
        <TabBar tabs={[...FILTER_TABS]} value={filter} onChange={(v) => setFilter(v as typeof filter)} />
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {!keys ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<KeyRound className="w-6 h-6" />}
          title="No keys here yet"
          text="Open a service and press Get API key. It takes a few seconds."
          action={
            <Button onClick={() => go(filter === "all" ? HOME : { name: "key", product: filter })}>
              <KeyRound className="w-4 h-4" /> Get an API key
            </Button>
          }
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-[#F1F5F9]/60 border-b border-[#F1F5F9]/10">
                <th className="px-5 py-3 font-bold">Key</th>
                <th className="px-5 py-3 font-bold">Service</th>
                <th className="px-5 py-3 font-bold">Type</th>
                <th className="px-5 py-3 font-bold">Created</th>
                <th className="px-5 py-3 font-bold">Last used</th>
                <th className="px-5 py-3 font-bold">Status</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]/10">
              {shown.map((k) => (
                <tr key={k.id} className={k.revoked ? "opacity-60" : ""}>
                  <td className="px-5 py-3.5">
                    <div className="font-bold text-[#F1F5F9]">{k.name}</div>
                    <div className="font-mono text-[11px] text-[#F1F5F9]/65 break-all">
                      {k.kind === "public" && k.key ? k.key : `${k.prefix}••••••••`}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-[#F1F5F9]/85 whitespace-nowrap">{k.product ? PRODUCTS[k.product].short : "All services"}</td>
                  <td className="px-5 py-3.5">
                    <Tag tone={k.kind === "secret" ? "violet" : "teal"}>{k.kind === "secret" ? "Secret" : "Public"}</Tag>
                  </td>
                  <td className="px-5 py-3.5 text-[#F1F5F9]/75 whitespace-nowrap" title={formatDateTime(k.created_at)}>
                    {timeAgo(k.created_at)}
                  </td>
                  <td className="px-5 py-3.5 text-[#F1F5F9]/75 whitespace-nowrap">{timeAgo(k.last_used_at)}</td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    {k.revoked ? (
                      <span className="text-xs font-bold text-red-500">Revoked {k.revoked_at ? timeAgo(k.revoked_at) : ""}</span>
                    ) : (
                      <span className="text-xs font-bold text-emerald-500">Active</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    {!k.revoked && (
                      <div className="flex justify-end gap-2">
                        {k.kind === "public" && k.key && <CopyButton value={k.key} />}
                        <Button variant="danger" size="sm" onClick={() => setRevoking(k)}>
                          Revoke
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <p className="text-xs text-[#F1F5F9]/60">A key works with every ThumbsUp service on your account. &quot;Service&quot; shows where you made it.</p>

      <Modal open={!!revoking} onClose={() => setRevoking(null)} title="Revoke this key?">
        <Notice tone="warning">
          Anything using <b>{revoking?.name}</b> stops working immediately. This can&apos;t be undone.
        </Notice>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setRevoking(null)}>
            Cancel
          </Button>
          <Button variant="danger" loading={busy} onClick={revoke}>
            Yes, revoke key
          </Button>
        </div>
      </Modal>
    </div>
  );
}

// ====================================================================== history: payments
function PaymentsHistory({ subs, go }: { subs?: TuSubscription[]; go: (s: Screen) => void }) {
  const [filter, setFilter] = useState<"all" | TuProduct>("all");
  const payments = useTuData<{ data: TuPayment[] }>(`/dashboard/billing/payments${filter === "all" ? "" : `?product=${filter}`}`);
  const planName = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#F1F5F9]">Payments</h1>
        <p className="text-sm text-[#F1F5F9]/70 mt-1">Your plan for each service and every payment you made.</p>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        {PRODUCT_IDS.map((p) => {
          const s = subs?.find((x) => x.product === p);
          return (
            <Card key={p} className="p-5 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <ProductIcon product={p} />
                <div>
                  <div className="text-sm font-bold text-[#F1F5F9]">{PRODUCTS[p].short}</div>
                  <div className="text-xs text-[#F1F5F9]/65">{s ? `${planName(s.plan)} plan · ${money(s.price_cents, s.currency)}/mo` : "…"}</div>
                </div>
              </div>
              <div className="text-[11px] text-[#F1F5F9]/60 flex-1">
                {s?.renews_at ? `Renews ${formatDateTime(s.renews_at)}` : "Free plan, nothing to pay."}
              </div>
              <Button size="sm" variant="secondary" onClick={() => go({ name: "plan", product: p })}>
                Change plan
              </Button>
            </Card>
          );
        })}
      </div>

      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[#F1F5F9]">Payment history</h2>
          <TabBar tabs={[...FILTER_TABS]} value={filter} onChange={(v) => setFilter(v as typeof filter)} />
        </div>
        {payments.error && <Notice tone="error">{payments.error}</Notice>}
        {!payments.data ? (
          <Spinner />
        ) : payments.data.data.length === 0 ? (
          <EmptyState
            icon={<Receipt className="w-6 h-6" />}
            title="No payments yet"
            text="When you choose a paid plan, the payment shows up here with its receipt number."
          />
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-[#F1F5F9]/60 border-b border-[#F1F5F9]/10">
                  <th className="px-5 py-3 font-bold">Date</th>
                  <th className="px-5 py-3 font-bold">What for</th>
                  <th className="px-5 py-3 font-bold">Amount</th>
                  <th className="px-5 py-3 font-bold">Status</th>
                  <th className="px-5 py-3 font-bold">Receipt no.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]/10">
                {payments.data.data.map((p) => (
                  <tr key={p.id}>
                    <td className="px-5 py-3.5 text-[#F1F5F9]/80 whitespace-nowrap">{formatDateTime(p.created_at)}</td>
                    <td className="px-5 py-3.5 text-[#F1F5F9]">
                      {p.description}
                      {p.method === "demo" && (
                        <span className="ml-2">
                          <Tag tone="slate">Demo</Tag>
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-bold text-[#F1F5F9] whitespace-nowrap">{money(p.amount_cents, p.currency)}</td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <span className={cx("text-xs font-bold", p.status === "paid" ? "text-emerald-500" : "text-red-500")}>
                        {p.status === "paid" ? "Paid" : p.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-[11px] text-[#F1F5F9]/65">{p.id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  );
}

// ====================================================================== server down / verify email
function OfflineCard({ onRetry }: { onRetry: () => void }) {
  return (
    <Card className="p-8 space-y-4 max-w-2xl">
      <div className="flex items-center gap-3">
        <ServerCrash className="w-6 h-6 text-amber-500" />
        <h2 className="text-lg font-bold text-[#F1F5F9]">The ThumbsUp server isn&apos;t running</h2>
      </div>
      <p className="text-sm text-[#F1F5F9]/75">
        Start it in a new terminal, then press <b>Try again</b>. It should be reachable at{" "}
        <code className="font-mono text-[#14B8A6]">{THUMBSUP_API_URL}</code>.
      </p>
      <CodeBlock language="powershell" code={"cd thumbsup-api\n.\\.venv\\Scripts\\python.exe -m uvicorn app.main:app --port 8001"} />
      <p className="text-xs text-[#F1F5F9]/65">
        If it stops with a red message, it&apos;s telling you which setting in <code className="font-mono">thumbsup-api/.env</code> to fix.
      </p>
      <Button onClick={onRetry}>Try again</Button>
    </Card>
  );
}

function VerifyBanner({ user, onVerified }: { user: TuUser; onVerified: (u: TuUser) => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await tuFetch<{ user: TuUser }>("/dashboard/auth/verify", { json: { code } });
      onVerified(r.user);
    } catch (err) {
      setMsg({ tone: "error", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setMsg(null);
    try {
      await tuFetch("/dashboard/auth/verify/resend", { method: "POST" });
      setMsg({ tone: "success", text: `New code sent to ${user.email}.` });
    } catch (err) {
      setMsg({ tone: "error", text: errorText(err) });
    }
  };

  return (
    <Card className="p-5 border-amber-500/40">
      <div className="flex flex-col lg:flex-row lg:items-center gap-4 justify-between">
        <div className="flex items-start gap-3">
          <MailCheck className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold text-[#F1F5F9]">Please verify your email address</div>
            <div className="text-xs text-[#F1F5F9]/70 mt-0.5">
              We sent a 6-digit code to <b>{user.email}</b>. Until you verify, emails can only go to your own address.
            </div>
          </div>
        </div>
        <form onSubmit={verify} className="flex gap-2 shrink-0">
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
            placeholder="123456"
            inputMode="numeric"
            className="w-32 text-center tracking-[0.3em] font-mono"
            required
          />
          <Button type="submit" loading={busy} disabled={code.length !== 6}>
            Verify
          </Button>
          <Button type="button" variant="ghost" onClick={resend}>
            Resend
          </Button>
        </form>
      </div>
      {msg && (
        <div className="mt-3">
          <Notice tone={msg.tone}>{msg.text}</Notice>
        </div>
      )}
    </Card>
  );
}
