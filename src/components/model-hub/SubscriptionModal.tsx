"use client";

import { useState } from "react";
import { Check, Copy, X } from "lucide-react";
import type { MarketplaceModel } from "./types";
import { useAuth } from "@/context/AuthContext";
import ServiceAuthModal from "@/components/auth/ServiceAuthModal";
import { backendApiV1Base, toAbsoluteApiUrl } from "@/lib/backendApiBase";
import { buildModelHubSnippets, type ModelHubSnippetLanguage } from "@/lib/modelHubSnippets";

interface Props {
  model: MarketplaceModel | null;
  open: boolean;
  onClose: () => void;
}

export default function SubscriptionModal({ model, open, onClose }: Props) {
  if (!open || !model) return null;
  return <OpenSubscription key={model.id} model={model} onClose={onClose} />;
}

function OpenSubscription({ model, onClose }: { model: MarketplaceModel; onClose: () => void }) {
  const [plan, setPlan] = useState("Pay-as-you-go");
  const [activatedPlan, setActivatedPlan] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [checkoutReady, setCheckoutReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorNeedsAuth, setErrorNeedsAuth] = useState(false);
  const { user, isAuthenticated, loading: authLoading, request } = useAuth();
  const [language, setLanguage] = useState<ModelHubSnippetLanguage>("cURL");
  const [copied, setCopied] = useState(false);
  const planOptions = [
    { name: "Pay-as-you-go", price: model.priceDisplay },
    ...(model.plans ?? [])
      .filter((item) => !/free|trial/i.test(`${item.name} ${item.price}`) && item.name.replace(/[\s-]/g, "").toLowerCase() !== "payasyougo")
      .filter((item, index, plans) => plans.findIndex((candidate) =>
        candidate.name.replace(/[\s-]/g, "").toLowerCase() === item.name.replace(/[\s-]/g, "").toLowerCase(),
      ) === index)
      .map((item) => ({ name: item.name, price: item.price })),
  ];
  const endpoint = toAbsoluteApiUrl(`${backendApiV1Base}/model-hub/${encodeURIComponent(model.id)}/invoke`);
  const snippets = buildModelHubSnippets(endpoint, "Hello from CODOS");

  const copySnippet = async () => {
    await navigator.clipboard.writeText(snippets[language]);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  const proceed = () => {
    if (authLoading) return;
    if (isAuthenticated && user) setCheckoutReady(true);
    else setAuthOpen(true);
  };
  const complete = async () => {
    if (authLoading) return;
    if (!isAuthenticated || !user) { setAuthOpen(true); return; }
    setBusy(true); setError(""); setErrorNeedsAuth(false);
    try {
      const response = await request(`/model-hub/${encodeURIComponent(model.id)}/checkout`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: plan === "Pay-as-you-go" ? "pay_as_you_go" : "developer" }),
      });
      const result = await response.json();
      if (!response.ok) {
        setErrorNeedsAuth(response.status === 401);
        throw new Error(typeof result.detail === "string" ? result.detail : "Checkout unavailable");
      }
      if (result.url) window.location.assign(result.url);
      else if (result.active_plan) setActivatedPlan(result.active_plan === "developer" ? "Developer" : "Pay-as-you-go");
      else throw new Error("Checkout unavailable");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your plan.");
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto glass-panel rounded-2xl p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#14B8A6]">Get API access</p>
            <h2 className="mt-1 text-lg font-bold">{model.name}</h2>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-lg border border-[#F1F5F9]/12 flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-2">
          {planOptions.map(({ name, price }) => (
            <button key={name} onClick={() => { setPlan(name); setActivatedPlan(null); setCheckoutReady(false); }} className={`p-3 rounded-xl border text-left ${plan === name ? "border-[#14B8A6]/60 bg-[#14B8A6]/10" : "border-[#F1F5F9]/12"}`}>
              <span className="text-xs font-bold">{name}</span>
              <span className="mt-1 block text-[10px] text-[#CBD5E1]">{price}</span>
            </button>
          ))}
        </div>
        {authLoading && <p role="status" className="mt-4 text-xs text-[#CBD5E1]">Checking your session…</p>}
        {!authLoading && isAuthenticated && user && <p className="mt-4 text-xs text-[#CBD5E1]">Signed in as {user.full_name} ({user.email})</p>}
        {!authLoading && !isAuthenticated && <button type="button" onClick={() => setAuthOpen(true)} className="mt-4 text-xs font-semibold text-[#14B8A6] underline">Sign Up or Sign In to Continue</button>}
        {checkoutReady && <p className="mt-3 text-xs text-[#CBD5E1]">Confirm {plan} for {model.name}. This purchase grants access to this model only.</p>}
        <button disabled={busy || authLoading} onClick={checkoutReady ? complete : proceed} className="mt-4 w-full h-10 rounded-xl bg-[#14B8A6] text-[#0F172A] text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60">
          <Check className="w-4 h-4" />{busy ? "Saving…" : checkoutReady ? "Confirm Plan & Continue" : "Continue"}
        </button>
        {activatedPlan && <p role="status" className="mt-2 text-center text-xs text-[#14B8A6]">{activatedPlan} is active for {model.name}.</p>}
        {error && <div role="alert" className="mt-3 rounded-xl border border-rose-500/30 p-3 text-xs text-rose-300">{error} <button onClick={() => errorNeedsAuth ? setAuthOpen(true) : complete()} className="ml-2 underline">{errorNeedsAuth ? "Login / Sign Up to Save" : "Retry save"}</button></div>}
        <div className="mt-5">
          <div className="flex items-center justify-between mb-2">
            <div className="flex gap-1">
              {(["cURL", "Python", "TypeScript"] as ModelHubSnippetLanguage[]).map((value) => (
                <button key={value} onClick={() => setLanguage(value)} className={`px-2.5 py-1.5 rounded-md text-[10px] ${language === value ? "bg-[#14B8A6]/20 text-[#14B8A6]" : "text-[#CBD5E1]"}`}>{value}</button>
              ))}
            </div>
            <button onClick={copySnippet} className="text-[10px] flex items-center gap-1 text-[#CBD5E1]">{copied ? <Check className="w-3 h-3 text-[#14B8A6]" /> : <Copy className="w-3 h-3" />}{copied ? "Copied" : "Copy"}</button>
          </div>
          <p className="my-2 text-xs">Set CODOS_API_KEY to a SkyBeak key created for this base model.</p>
          <pre className="overflow-x-auto rounded-xl bg-[#090D16] border border-[#F1F5F9]/10 p-4 text-[11px] leading-relaxed text-[#CBD5E1]">{snippets[language]}</pre>
        </div>
      </div>
      <ServiceAuthModal open={authOpen} serviceName={model.name} onClose={() => setAuthOpen(false)} onSuccess={() => setCheckoutReady(true)} />
    </div>
  );
}
