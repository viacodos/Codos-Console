"use client";

import { useState } from "react";
import { ArrowUpRight, KeyRound, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth, type Service } from "@/context/AuthContext";

type ServiceType = Service["service_type"];
type WorkspaceTab = "voice" | "llm";
type PaidPlan = "starter" | "pro" | "enterprise";

const offerings: { id: ServiceType; name: string; description: string; tab: WorkspaceTab }[] = [
  { id: "call_colleague", name: "Call Colleague", description: "Voice colleague API and service", tab: "voice" },
  { id: "skybeak", name: "SkyBeak AI Models", description: "AI models and assistant workspace", tab: "llm" },
];

function WorkspaceProfileSkeleton({ heading, panel }: { heading: string; panel: string }) {
  return (
    <section className="space-y-6" role="status" aria-busy="true">
      <span className="sr-only">Loading profile and workspace…</span>
      <div>
        <span className="codos-skel h-3 w-32" />
        <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{heading}</h1>
        <span className="codos-skel mt-2 h-4 w-72 max-w-full" />
      </div>

      <div className={`relative overflow-hidden rounded-3xl border p-5 backdrop-blur-xl sm:p-7 ${panel}`} aria-hidden="true">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <span className="codos-skel h-3 w-24" />
            <span className="codos-skel h-6 w-44" />
          </div>
          <span className="codos-skel h-6 w-20 rounded-full" />
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {["w-40", "w-28", "w-32", "w-36"].map((w, idx) => (
            <div key={idx} className="space-y-2">
              <span className="codos-skel h-3 w-20" />
              <span className={`codos-skel h-4 ${w} max-w-full`} />
            </div>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/15 bg-emerald-400/5 p-4">
          <div className="space-y-2">
            <span className="codos-skel h-4 w-28" />
            <span className="codos-skel h-3.5 w-44" />
          </div>
          <span className="codos-skel h-9 w-28 rounded-xl" />
        </div>
      </div>

      <div className="space-y-2" aria-hidden="true">
        <span className="codos-skel h-3 w-32" />
        <span className="codos-skel h-6 w-44" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2" aria-hidden="true">
        {[0, 1].map((idx) => (
          <div key={idx} className={`rounded-3xl border p-5 backdrop-blur-xl sm:p-6 space-y-5 ${panel}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2.5">
                <span className="codos-skel h-5 w-5 rounded-md" />
                <span className="codos-skel h-5 w-36" />
                <span className="codos-skel h-3.5 w-52 max-w-full" />
              </div>
              <span className="codos-skel h-6 w-28 rounded-full" />
            </div>
            <div className="border-t border-current/10 pt-4 space-y-2">
              <span className="codos-skel h-4 w-36" />
              <span className="codos-skel h-4 w-48 max-w-full" />
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="codos-skel h-9 w-36 rounded-xl" />
              <span className="codos-skel h-9 w-28 rounded-xl" />
              <span className="codos-skel h-9 w-28 rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function UserWorkspaceDashboard({ launch, heading = "My Profile & Workspace", isLightTheme = false }: {
  launch: (tab: WorkspaceTab) => void;
  heading?: string;
  isLightTheme?: boolean;
}) {
  const { user, dashboard, loading, request, refresh } = useAuth();
  const [plans, setPlans] = useState<Record<ServiceType, PaidPlan>>({ call_colleague: "starter", skybeak: "starter" });
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);

  const panel = isLightTheme
    ? "border-[#14213D]/15 bg-white/85 text-[#14213D] shadow-[0_18px_50px_rgba(20,33,61,0.08)]"
    : "border-emerald-300/15 bg-[#102332]/80 text-slate-100 shadow-[0_20px_60px_rgba(0,0,0,0.22)]";
  const muted = isLightTheme ? "text-[#14213D]/65" : "text-slate-400";

  if (loading || (user && !dashboard)) {
    return <WorkspaceProfileSkeleton heading={heading} panel={panel} />;
  }

  if (!user || !dashboard) return null;

  async function onboard(service: ServiceType) {
    setBusy(service);
    setMessage("");
    setNewKey(null);
    try {
      const response = await request(`/users/me/onboard/${service}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: plans[service] }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Onboarding failed");
      await refresh();
      setMessage(`${service === "skybeak" ? "SkyBeak" : "Call Colleague"} ${plans[service]} plan selected. Payment is pending.`);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Onboarding failed");
    } finally {
      setBusy(null);
    }
  }

  async function createMasterKey() {
    setBusy("master");
    setMessage("");
    setNewKey(null);
    try {
      const response = await request("/users/me/api-key", { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Could not create key");
      setNewKey(result.api_key);
      await refresh();
      setMessage("Save this master API key now. It is shown only once.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not create key");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-emerald-400">Via Codos account</p>
          <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{heading}</h1>
          <p className={`mt-2 text-sm ${muted}`}>Manage your identity, API key, and service plans in one place.</p>
        </div>
      </div>

      <div className={`relative overflow-hidden rounded-3xl border p-5 backdrop-blur-xl sm:p-7 ${panel}`}>
        <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div><p className={`text-xs uppercase tracking-widest ${muted}`}>Account profile</p><h2 className="mt-1 text-xl font-bold">{user.full_name}</h2></div>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-bold capitalize text-emerald-300"><ShieldCheck className="h-3.5 w-3.5" />{user.role}</span>
        </div>
        <dl className="relative mt-6 grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Email", user.email], ["Country", user.country || "Not set"],
            ["WhatsApp / Telegram", user.contact_number || "Not set"],
            ["SSO status", user.auth_provider === "google" ? "Google connected" : "Email account"],
          ].map(([label, value]) => <div key={label}><dt className={`text-xs ${muted}`}>{label}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>)}
        </dl>
        <div className="relative mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/15 bg-emerald-400/5 p-4">
          <div className="flex items-start gap-3"><KeyRound className="mt-0.5 h-5 w-5 text-emerald-300" /><div><p className="text-sm font-semibold">Master API key</p><p className={`mt-1 font-mono text-xs ${muted}`}>{dashboard.master_api_key_prefix || "No key created"}</p></div></div>
          <button onClick={createMasterKey} disabled={busy === "master"} className="rounded-xl bg-emerald-400 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-300 disabled:opacity-50">{dashboard.master_api_key_prefix ? "Rotate key" : "Create key"}</button>
        </div>
      </div>

      {message && <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-300">{message}</p>}
      {newKey && <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm"><p className="font-semibold text-amber-200">Copy this key now</p><code className="mt-2 block break-all select-all">{newKey}</code></div>}

      <div><p className="text-xs font-bold uppercase tracking-[0.22em] text-emerald-400">Service onboarding</p><h2 className="mt-1 text-xl font-bold">Via Codos services</h2></div>
      <div className="grid gap-4 lg:grid-cols-2">
        {offerings.map((item) => {
          const service = dashboard.services[item.id];
          const isPaidActive = service?.status === "active" && service.plan !== "free";
          const status = isPaidActive ? "Onboarded / Active" : service?.status === "pending_billing" ? "Pending Billing" : service?.plan === "free" ? "Plan upgrade required" : "Not Onboarded";
          return <article key={item.id} className={`relative overflow-hidden rounded-3xl border p-5 backdrop-blur-xl sm:p-6 ${panel}`}>
            <div className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-teal-400/10 blur-3xl" />
            <div className="relative flex flex-wrap items-start justify-between gap-3"><div><Sparkles className="mb-3 h-5 w-5 text-emerald-300" /><h3 className="text-lg font-bold">{item.name}</h3><p className={`mt-1 text-sm ${muted}`}>{item.description}</p></div><span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-300">{status}</span></div>
            <div className={`relative mt-5 grid gap-2 border-t pt-4 text-sm ${isLightTheme ? "border-[#14213D]/10" : "border-slate-600/50"}`}><p>Current plan: <strong>{service?.plan === "free" ? "Legacy plan" : service?.plan || "None"}</strong></p><p>Service API key: <span className="font-mono">{isPaidActive ? service?.api_key_prefix || "Not issued" : "Not issued"}</span></p></div>
            <div className="relative mt-5 flex flex-wrap gap-2">{isPaidActive && <button onClick={() => launch(item.tab)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-300">Launch workspace<ArrowUpRight className="h-4 w-4" /></button>}<select aria-label={`${item.name} paid plan`} value={plans[item.id]} onChange={event => setPlans({ ...plans, [item.id]: event.target.value as PaidPlan })} className={`rounded-xl border px-3 py-2 text-sm ${isLightTheme ? "border-[#14213D]/20 bg-white" : "border-slate-600 bg-slate-900"}`}><option value="starter">Starter</option><option value="pro">Pro</option><option value="enterprise">Enterprise</option></select><button disabled={busy === item.id} onClick={() => onboard(item.id)} className="rounded-xl border border-emerald-400/40 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-400/10 disabled:opacity-50">{service ? "Select plan" : "Onboard now"}</button></div>
          </article>;
        })}
      </div>
    </section>
  );
}
