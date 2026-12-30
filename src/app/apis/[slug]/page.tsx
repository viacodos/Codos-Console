"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Check, ChevronRight, Copy, ExternalLink, KeyRound } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { SeoFooter } from "@/components/SeoFooter";
import { getMarketplaceApiBySlug } from "@/lib/apiMarketplaceApi";
import type { ApiPricingPlan, MarketplaceApi } from "@/components/api-marketplace/types";
import ApiDocsViewer from "@/components/api-marketplace/ApiDocsViewer";
import ApiPricingPlans from "@/components/api-marketplace/ApiPricingPlans";
import ApiKeyManager from "@/components/api-marketplace/ApiKeyManager";
import ApiUsageAnalytics from "@/components/api-marketplace/ApiUsageAnalytics";
import { useAuth } from "@/context/AuthContext";
import ServiceAuthModal from "@/components/auth/ServiceAuthModal";
import { saveServiceSelection, needsAuthentication } from "@/lib/serviceOnboarding";

type Tab = "Documentation" | "Pricing & Plans" | "API Keys" | "Usage & Analytics" | "Overview & SLA";

export default function ApiDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  return <Suspense fallback={<main className="min-h-screen bg-[#0F172A] text-[#F1F5F9]"><Navbar activeView="landing" /><div className="pt-28 px-6 text-sm">Loading API...</div></main>}><ApiDetailContent params={params} /></Suspense>;
}

function ApiDetailContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [api, setApi] = useState<MarketplaceApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>("Documentation");
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const [selectedPlan, setSelectedPlan] = useState<ApiPricingPlan | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [checkoutErrorNeedsAuth, setCheckoutErrorNeedsAuth] = useState(false);
  const { user, isAuthenticated, loading: authLoading, request, refresh } = useAuth();

  useEffect(() => {
    if (!slug) return;
    let active = true;
    getMarketplaceApiBySlug(slug).then((result) => {
      if (!active) return;
      setApi(result);
      setLoading(false);
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (tab === "pricing") setActiveTab("Pricing & Plans");
      if (tab === "keys") setActiveTab("API Keys");
    }).catch((error: unknown) => {
      console.error("Could not load API detail", error);
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [slug]);

  const copyBaseUrl = async () => {
    if (!api) return;
    try {
      await navigator.clipboard.writeText(api.baseUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch (error) {
      console.error("Could not copy API base URL", error);
      setNotice("Clipboard unavailable; select and copy the base URL.");
    }
  };

  const openKeys = () => {
    setActiveTab("API Keys");
    setNotice("");
  };

  const choosePlan = (plan: ApiPricingPlan) => {
    setSelectedPlan(plan); setCheckoutError("");
  };
  const complete = async () => {
    if (!selectedPlan || !api) return;
    if (authLoading) return;
    if (!isAuthenticated || !user) { setAuthOpen(true); return; }
    setCheckoutBusy(true); setCheckoutError(""); setCheckoutErrorNeedsAuth(false);
    try {
      const plan =
        selectedPlan.id === "enterprise"
          ? "enterprise"
          : selectedPlan.id === "pro" || selectedPlan.id === "pro-monthly"
            ? "pro"
            : "starter";
      const service = api.slug.startsWith("skybeak") ? "skybeak" : "call_colleague";
      const result = await saveServiceSelection(request, service, plan);
      await refresh();
      setNotice(
        result.status === "active"
          ? `${selectedPlan.name} is active on your account.`
          : `${selectedPlan.name} plan saved (pending billing activation).`
      );
    } catch (cause) { setCheckoutErrorNeedsAuth(needsAuthentication(cause)); setCheckoutError(cause instanceof Error ? cause.message : "Could not save your plan."); }
    finally { setCheckoutBusy(false); }
  };

  const tabs: Tab[] = ["Documentation", "Pricing & Plans", "API Keys", "Usage & Analytics", "Overview & SLA"];
  if (loading) return <main className="min-h-screen bg-[#0F172A] text-[#F1F5F9]"><Navbar activeView="landing" /><div className="pt-28 px-6 text-sm">Loading API...</div></main>;
  if (!api) return (
    <main className="min-h-screen bg-[#0F172A] text-[#F1F5F9]"><Navbar activeView="landing" /><div className="pt-28 px-6 text-center"><h1 className="text-xl font-bold">API not found</h1><Link href="/apis" className="mt-4 inline-block text-sm text-[#14B8A6]">Return to API Marketplace</Link></div></main>
  );

  return (
    <main className="min-h-screen bg-[#0F172A] text-[#F1F5F9]">
      <Navbar activeView="landing" />
      <div className="mx-auto max-w-7xl px-5 sm:px-8 pt-24 pb-16">
        <nav className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1]">
          <Link href="/apis" className="hover:text-[#14B8A6]">API Marketplace</Link><ChevronRight className="w-3 h-3" /><span>{api.category}</span><ChevronRight className="w-3 h-3" /><span className="text-[#F1F5F9]">{api.name}</span>
        </nav>
        <header className="mt-5 glass-panel rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] px-2.5 py-1 rounded-full font-bold bg-[#14B8A6] text-[#0F172A]">Via Codos Official</span>
                {api.developerVerified && <BadgeCheck className="w-4 h-4 text-[#14B8A6]" />}
                <span className="text-[10px] px-2 py-1 rounded-full border border-[#F1F5F9]/12">{api.version}</span>
              </div>
              <h1 className="mt-3 text-2xl sm:text-3xl font-bold">{api.name}</h1>
              <p className="mt-2 text-sm text-[#CBD5E1]">{api.tagline}</p>
              <button onClick={copyBaseUrl} className="mt-3 max-w-full inline-flex items-center gap-2 rounded-lg border border-[#F1F5F9]/12 px-2.5 py-1.5 text-[10px] font-mono hover:border-[#14B8A6]/50">
                <span className="truncate">{api.baseUrl}</span>{copied ? <Check className="w-3 h-3 text-[#14B8A6]" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="glass-panel-subtle rounded-xl px-4 py-3"><p className="text-[9px] text-[#CBD5E1]">Uptime SLA</p><p className="mt-1 text-sm font-bold text-[#14B8A6]">{api.uptimeSla}%</p></div>
              <div className="glass-panel-subtle rounded-xl px-4 py-3"><p className="text-[9px] text-[#CBD5E1]">Avg. latency</p><p className="mt-1 text-sm font-bold">{api.avgLatencyMs} ms</p></div>
              <button onClick={openKeys} className="h-11 px-4 rounded-xl bg-[#14B8A6] text-[#0F172A] text-xs font-bold inline-flex items-center justify-center gap-2"><KeyRound className="w-4 h-4" />Get API Key / Subscribe</button>
            </div>
          </div>
        </header>
        {notice && (
          <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#14B8A6]/30 bg-[#14B8A6]/10 px-4 py-2.5 text-xs text-[#14B8A6]">
            <span>{notice}</span>
            {api.slug === "call-colleague-api" && (
              <Link href="/console#voice" className="font-bold underline hover:opacity-85">
                Open Call Colleague Setup →
              </Link>
            )}
          </div>
        )}
        {selectedPlan && <div className="mt-3 rounded-xl border border-[#14B8A6]/30 bg-[#14B8A6]/5 p-4 text-sm">
          <p className="font-semibold">{api.name} plan: {selectedPlan.name} ({selectedPlan.priceDisplay})</p>
          {api.slug === "call-colleague-api" && (
            <p className="mt-1.5 text-xs text-[#CBD5E1]">
              This activates your Call Colleague subscription and API access. Configure your AI receptionist persona, Google Calendar, and phone number in the Console.
            </p>
          )}
          {authLoading && <p role="status" className="mt-2 text-xs text-[#CBD5E1]">Checking your session…</p>}
          {!authLoading && isAuthenticated && user && <p className="mt-1 text-xs text-[#CBD5E1]">Signed in as {user.full_name} ({user.email})</p>}
          {!authLoading && !isAuthenticated && <button type="button" onClick={() => setAuthOpen(true)} className="mt-3 text-xs font-semibold text-[#14B8A6] underline">Sign Up or Sign In to Continue</button>}
          {!authLoading && isAuthenticated && user && (
            <>
              <p className="mt-2 text-xs text-[#CBD5E1]">Confirming saves this plan to your Via Codos account. Complete billing or admin activation to unlock live provisioning and API keys.</p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button disabled={checkoutBusy} onClick={complete} className="rounded-lg bg-[#14B8A6] px-4 py-2 text-xs font-bold text-[#0F172A] disabled:opacity-60">{checkoutBusy ? "Saving…" : "Confirm Plan & Continue"}</button>
                {api.slug === "call-colleague-api" && (
                  <Link href="/console#voice" className="inline-flex items-center rounded-lg border border-[#F1F5F9]/20 px-4 py-2 text-xs font-semibold text-[#F1F5F9] hover:border-[#14B8A6]/60">
                    Open Call Colleague Setup →
                  </Link>
                )}
              </div>
            </>
          )}
          {checkoutError && <p role="alert" className="mt-2 text-xs text-rose-300">{checkoutError} <button onClick={() => checkoutErrorNeedsAuth ? setAuthOpen(true) : complete()} className="underline">{checkoutErrorNeedsAuth ? "Login / Sign Up to Save" : "Retry save"}</button></p>}
        </div>}
        <div className="mt-5 flex gap-1 overflow-x-auto rounded-xl border border-[#F1F5F9]/10 bg-[#090D16]/40 p-1">
          {tabs.map((tab) => <button key={tab} onClick={() => setActiveTab(tab)} className={`whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold ${activeTab === tab ? "bg-[#14B8A6] text-[#0F172A]" : "text-[#CBD5E1] hover:bg-[#F1F5F9]/6"}`}>{tab}</button>)}
        </div>
        <div className="mt-5">
          {activeTab === "Documentation" && <ApiDocsViewer api={api} />}
          {activeTab === "Pricing & Plans" && <ApiPricingPlans api={api} onSubscribe={choosePlan} />}
          {activeTab === "API Keys" && <ApiKeyManager apiSlug={api.slug} defaultRateLimitRpm={api.rateLimitRpm} />}
          {activeTab === "Usage & Analytics" && <ApiUsageAnalytics api={api} />}
          {activeTab === "Overview & SLA" && (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4">
              <section className="glass-panel rounded-2xl p-5 space-y-5">
                <div><h2 className="text-sm font-bold">Overview</h2><p className="mt-2 text-sm text-[#CBD5E1] leading-relaxed">{api.description}</p></div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <Info title="Authentication" value={api.authMethod} />
                  <Info title="Rate limit" value={`${api.rateLimitRpm.toLocaleString()} requests / minute`} />
                  <Info title="Availability SLA" value={`${api.uptimeSla}% uptime`} />
                  <Info title="Average latency" value={`${api.avgLatencyMs} ms`} />
                </div>
                <div><h2 className="text-sm font-bold">Authentication guide</h2><p className="mt-2 text-xs text-[#CBD5E1]">Create a key in the API Keys tab and send it in the Authorization header using the authentication method listed for this API. Keep live credentials in a server-side secret store; never expose them in browser code.</p></div>
                <a href={`mailto:${api.supportContact}`} className="inline-flex items-center gap-1 text-xs text-[#14B8A6]">Contact {api.developerName} support <ExternalLink className="w-3 h-3" /></a>
                <p className="text-[10px] text-[#CBD5E1]/70">Terms and data handling are provided by the API publisher and the CODOS platform agreement.</p>
              </section>
              <aside className="glass-panel rounded-2xl p-5 h-fit"><p className="text-[10px] uppercase tracking-wider text-[#CBD5E1]/70">Provider</p><p className="mt-2 text-sm font-bold">{api.developerName}</p><p className="mt-1 text-xs text-[#CBD5E1]">Via Codos Official</p><div className="mt-4 border-t border-[#F1F5F9]/10 pt-4"><p className="text-[10px] text-[#CBD5E1]">Support</p><a className="mt-1 block text-xs text-[#14B8A6] break-all" href={`mailto:${api.supportContact}`}>{api.supportContact}</a></div></aside>
            </div>
          )}
        </div>
      </div>
      <SeoFooter />
      <ServiceAuthModal open={authOpen} serviceName={`${api.name} plan`} onClose={() => setAuthOpen(false)} />
    </main>
  );
}

function Info({ title, value }: { title: string; value: string }) {
  return <div className="rounded-xl border border-[#F1F5F9]/10 p-4"><p className="text-[10px] text-[#CBD5E1]">{title}</p><p className="mt-1 text-sm font-bold">{value}</p></div>;
}
