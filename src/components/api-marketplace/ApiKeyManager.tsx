"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, RefreshCw, ShieldCheck } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import ServiceAuthModal from "@/components/auth/ServiceAuthModal";

export default function ApiKeyManager({ apiSlug }: { apiSlug: string; defaultRateLimitRpm: number }) {
  const { user, dashboard, request, refresh, validateSession } = useAuth();
  const service = apiSlug.startsWith("skybeak") ? "skybeak" : "call_colleague";
  const subscription = dashboard?.services[service];
  const [authOpen, setAuthOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const generate = async () => {
    setError("");
    if (!await validateSession()) { setAuthOpen(true); return; }
    setBusy(true);
    try {
      const response = await request(`/users/me/service-key/${service}`, { method: "POST" });
      if (!response.ok) {
        if (response.status === 401) setAuthOpen(true);
        const body = await response.json().catch(() => ({})) as { detail?: string };
        throw new Error(body.detail || `Could not generate an API key (${response.status}).`);
      }
      const result = await response.json() as { api_key: string };
      setSecret(result.api_key);
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the API key."); }
    finally { setBusy(false); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(secret); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }
    catch { setError("Clipboard unavailable. Select and copy the key manually."); }
  };

  return <section className="glass-panel rounded-2xl p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-base font-bold">API Keys</h2><p className="mt-1 text-xs text-[#CBD5E1]">Manage the key for your {service === "skybeak" ? "SkyBeak" : "Call Colleague"} subscription.</p></div>
      {subscription?.status === "active" && <button onClick={generate} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-[#14B8A6] px-3 py-2 text-xs font-bold text-[#0F172A] disabled:opacity-60"><RefreshCw className="h-4 w-4" />{busy ? "Generating…" : "Generate / Rotate Key"}</button>}
    </div>
    {!user && <div className="mt-5 rounded-xl border border-[#14B8A6]/30 p-4 text-sm text-[#CBD5E1]">Sign in to manage your API key. <button onClick={() => setAuthOpen(true)} className="ml-2 font-bold text-[#14B8A6] underline">Login / Sign Up</button></div>}
    {user && subscription?.status !== "active" && <div className="mt-5 rounded-xl border border-amber-400/25 p-4 text-sm text-[#CBD5E1]">{subscription?.status === "pending_billing" ? "Your plan is saved and awaiting billing activation. Complete billing or contact your administrator to activate API key access." : "Choose a paid plan to activate API key access."} <Link href={`/apis/${apiSlug}?tab=pricing`} className="ml-2 font-bold text-[#14B8A6] underline">View plans</Link></div>}
    {subscription?.status === "active" && <div className="mt-5 rounded-xl border border-white/10 bg-[#0B1423] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300"><ShieldCheck className="h-4 w-4" /> Active {subscription.plan} plan</div>
        {service === "call_colleague" && (
          <Link href="/console#voice" className="rounded-lg border border-[#14B8A6]/40 px-3 py-1.5 text-xs font-semibold text-[#14B8A6] hover:bg-[#14B8A6]/10">
            Configure Voice Agent &amp; Phone in Console →
          </Link>
        )}
      </div>
      <p className="mt-2 font-mono text-sm text-[#CBD5E1]">{subscription.api_key_prefix || "No key yet"}</p>
      <p className="mt-2 text-xs text-[#CBD5E1]">Generating a new key replaces the previous key. Copy the new secret when it appears.</p>
    </div>}
    {secret && <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4"><p className="text-xs font-bold text-amber-200">One-time secret reveal</p><div className="mt-2 flex flex-wrap items-center gap-2"><code className="break-all text-xs">{secret}</code><button onClick={copy} className="inline-flex items-center gap-1 rounded-lg border border-white/20 px-2 py-1 text-xs">{copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}{copied ? "Copied" : "Copy"}</button></div></div>}
    {error && <p role="alert" className="mt-4 rounded-xl border border-rose-500/30 p-3 text-xs text-rose-300">{error} <button onClick={() => setAuthOpen(true)} className="ml-2 font-bold underline">Login / Sign Up to Save</button></p>}
    <ServiceAuthModal open={authOpen} serviceName={service === "skybeak" ? "SkyBeak" : "Call Colleague"} onClose={() => setAuthOpen(false)} />
  </section>;
}
