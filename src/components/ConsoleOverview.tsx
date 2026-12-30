"use client";

import React, { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  CreditCard,
  PhoneCall,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { fetchAnalyticsSnapshot } from "@/lib/analytics/api";
import { detectBrowserTimezone, resolvePresetRange } from "@/lib/analytics/dateRanges";
import type { AnalyticsSnapshot, UsageAlertItem } from "@/types/analytics";

type ConsoleTab = "overview" | "profile" | "voice" | "llm" | "analytics" | "billing";

interface Props {
  isLightTheme: boolean;
  onSelectTab: (tab: ConsoleTab) => void;
}

const fmtInt = (value: number) => value.toLocaleString("en-US");
const fmtUsd = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

const ALERT_RANK: Record<UsageAlertItem["severity"], number> = {
  exhausted: 0,
  critical: 1,
  warning: 2,
};

function formatSubStatus(
  sub: { status: "active" | "pending_billing"; plan: string } | undefined
) {
  if (!sub) return { label: "Not configured", active: false };
  if (sub.status === "active") return { label: `Active · ${sub.plan}`, active: true };
  return { label: `Pending billing · ${sub.plan}`, active: false };
}

export const ConsoleOverview: React.FC<Props> = ({ isLightTheme, onSelectTab }) => {
  const { user, dashboard, request } = useAuth();
  if (!user) {
    return (
      <div className="space-y-8 animate-in fade-in duration-200">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F1F5F9]">
            Codos Console Overview
          </h1>
          <p className="text-xs sm:text-sm text-[#F1F5F9]/75 mt-1">
            Sign in to view your live service balances, subscriptions, and 30-day usage across Call Colleague, SkyBeak AI, and API Marketplace.
          </p>
        </div>

        <section className="p-8 rounded-2xl glass-panel border border-[#F1F5F9]/12 text-center space-y-4">
          <BarChart3 className="w-9 h-9 text-[#14B8A6] mx-auto" />
          <h2 className="text-lg font-bold text-[#F1F5F9]">
            Connect your account for live metrics
          </h2>
          <p className="text-xs text-[#F1F5F9]/75 max-w-md mx-auto">
            Overview balances and activity are pulled directly from your account records. No demo numbers are shown.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              href="/console"
              className="codos-cta-btn inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#14B8A6] text-[#0F172A] text-xs font-bold"
            >
              Sign in to Console
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/models"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#F1F5F9]/20 text-xs font-semibold text-[#F1F5F9] hover:border-[#14B8A6]/60"
            >
              Browse Model Hub
            </Link>
            <Link
              href="/apis"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#F1F5F9]/20 text-xs font-semibold text-[#F1F5F9] hover:border-[#14B8A6]/60"
            >
              Explore API Marketplace
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <AuthenticatedOverview
      key={user.id}
      isLightTheme={isLightTheme}
      onSelectTab={onSelectTab}
      services={dashboard?.services}
      request={request}
    />
  );
};

function AuthenticatedOverview({
  isLightTheme,
  onSelectTab,
  services,
  request,
}: Props & {
  services: ReturnType<typeof useAuth>["dashboard"] extends infer D
    ? D extends { services: infer S }
      ? S
      : undefined
    : undefined;
  request: ReturnType<typeof useAuth>["request"];
}) {
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  const loadSnapshot = useCallback(
    async (signal?: AbortSignal) => {
      const timezone = detectBrowserTimezone();
      const { start, end } = resolvePresetRange("last_30_days", timezone);
      return fetchAnalyticsSnapshot(
        request,
        {
          start,
          end,
          timezone,
          service: "overview",
          preset: "last_30_days",
          agentId: "",
          modelId: "",
          productId: "",
          channel: "all",
        },
        signal
      );
    },
    [request]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadSnapshot(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setError("");
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load your account overview right now."
        );
        setLoading(false);
      });
    return () => controller.abort();
  }, [loadSnapshot, revision]);

  const handleRefresh = () => {
    setLoading(true);
    setError("");
    setRevision((v) => v + 1);
  };

  const balances = snapshot?.balances;
  const voiceSub = formatSubStatus(services?.call_colleague);
  const skybeakSub = formatSubStatus(services?.skybeak);
  const activeCount = [voiceSub.active, skybeakSub.active].filter(Boolean).length;

  const sortedAlerts = [...(snapshot?.alerts ?? [])].sort(
    (a, b) => ALERT_RANK[a.severity] - ALERT_RANK[b.severity]
  );

  const cardSurface = isLightTheme
    ? "bg-white border-[#0B0B0C]/12"
    : "glass-panel border-[#F1F5F9]/12";

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F1F5F9]">
            Codos Console Overview
          </h1>
          <p className="text-xs sm:text-sm text-[#F1F5F9]/75 mt-1">
            Live balances, subscriptions, and last 30 days of activity across your account.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-[#F1F5F9]/15 px-3.5 py-2 text-xs font-semibold text-[#F1F5F9] hover:border-[#14B8A6]/60 disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-[#F1F5F9]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={handleRefresh}
            className="font-semibold text-[#14B8A6] underline cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Key Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className={`p-5 rounded-2xl border space-y-2 ${cardSurface}`}>
          <div className="flex items-center justify-between text-xs text-[#F1F5F9]/75 font-medium">
            <span>Voice Minutes Remaining</span>
            <PhoneCall className="w-4 h-4 text-[#14B8A6]" />
          </div>
          {loading && !snapshot ? (
            <div className="space-y-2" aria-hidden="true">
              <span className="codos-skel h-8 w-28" />
              <span className="codos-skel h-3.5 w-44 max-w-full" />
            </div>
          ) : (
            <>
              <div className="text-2xl font-bold font-mono text-[#F1F5F9]">
                {balances?.minutes == null
                  ? "Unconfigured"
                  : `${fmtInt(balances.minutes)} min`}
              </div>
              <div className="text-[11px] text-[#14B8A6] font-medium">
                {snapshot?.voice
                  ? `${fmtInt(snapshot.voice.billedMinutes)} billed min · ${fmtInt(snapshot.voice.totalCalls)} calls (30d)`
                  : "Current account balance"}
              </div>
            </>
          )}
        </div>

        <div className={`p-5 rounded-2xl border space-y-2 ${cardSurface}`}>
          <div className="flex items-center justify-between text-xs text-[#F1F5F9]/75 font-medium">
            <span>SkyBeak AI Tokens Remaining</span>
            <BarChart3 className="w-4 h-4 text-[#14B8A6]" />
          </div>
          {loading && !snapshot ? (
            <div className="space-y-2" aria-hidden="true">
              <span className="codos-skel h-8 w-28" />
              <span className="codos-skel h-3.5 w-44 max-w-full" />
            </div>
          ) : (
            <>
              <div className="text-2xl font-bold font-mono text-[#F1F5F9]">
                {balances?.tokens == null ? "Unconfigured" : fmtInt(balances.tokens)}
              </div>
              <div className="text-[11px] text-[#14B8A6] font-medium">
                {snapshot?.skybeak
                  ? `${fmtInt(snapshot.skybeak.totalTokens)} tokens · ${fmtInt(snapshot.skybeak.recordedRequests)} requests (30d)`
                  : "Current account balance"}
              </div>
            </>
          )}
        </div>

        <div className={`p-5 rounded-2xl border space-y-2 ${cardSurface}`}>
          <div className="flex items-center justify-between text-xs text-[#F1F5F9]/75 font-medium">
            <span>API Marketplace Credits</span>
            <CreditCard className="w-4 h-4 text-[#14B8A6]" />
          </div>
          {loading && !snapshot ? (
            <div className="space-y-2" aria-hidden="true">
              <span className="codos-skel h-8 w-28" />
              <span className="codos-skel h-3.5 w-44 max-w-full" />
            </div>
          ) : (
            <>
              <div className="text-2xl font-bold font-mono text-[#F1F5F9]">
                {balances?.prepaidCents == null
                  ? "Unconfigured"
                  : fmtUsd(balances.prepaidCents)}
              </div>
              <div className="text-[11px] text-[#14B8A6] font-medium">
                {snapshot?.marketplace
                  ? `${fmtInt(snapshot.marketplace.recordedRequests)} gateway requests (30d)`
                  : "Available prepaid balance"}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Subscribed Platform Services Grid */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#F1F5F9]">
            Platform Services
          </h2>
          <span className="text-xs font-semibold text-[#14B8A6]">
            {activeCount} of 2 Subscriptions Active
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Call Colleague */}
          <div className={`p-5 rounded-2xl border space-y-4 flex flex-col justify-between ${cardSurface}`}>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white p-1 overflow-hidden shadow border border-black/10 shrink-0">
                    <Image
                      src="/assets/call-colleague-logo.jpg"
                      alt="Call Colleague Logo"
                      width={40}
                      height={40}
                      className="object-contain w-full h-full"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#F1F5F9] truncate">
                      Call Colleague
                    </h3>
                    <span className="text-[10px] text-[#14B8A6] font-mono font-semibold block truncate">
                      {voiceSub.label}
                    </span>
                  </div>
                </div>
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    voiceSub.active
                      ? isLightTheme
                        ? "bg-[#14213D]"
                        : "bg-[#14B8A6]"
                      : "bg-[#F1F5F9]/25"
                  }`}
                />
              </div>
              {loading && !snapshot ? (
                <div className="space-y-2" aria-hidden="true">
                  <span className="codos-skel h-3.5 w-full" />
                  <span className="codos-skel h-3.5 w-3/4" />
                </div>
              ) : (
                <p className="text-xs text-[#F1F5F9]/75 leading-relaxed">
                  {snapshot?.voice
                    ? `${fmtInt(snapshot.voice.agents.length)} agent${snapshot.voice.agents.length === 1 ? "" : "s"} · ${fmtInt(snapshot.voice.totalCalls)} calls recorded in the last 30 days.`
                    : "Autonomous voice telephony agent handling inbound support and scheduling."}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSelectTab("voice")}
              className="codos-cta-btn w-full py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0F172A] text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>Open Call Colleague</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* SkyBeak AI */}
          <div className={`p-5 rounded-2xl border space-y-4 flex flex-col justify-between ${cardSurface}`}>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white p-1 overflow-hidden shadow border border-black/10 shrink-0">
                    <Image
                      src="/assets/sky-beak-llm-logo.jpg"
                      alt="SkyBeak AI Logo"
                      width={40}
                      height={40}
                      className="object-contain w-full h-full"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#F1F5F9] truncate">
                      SkyBeak AI Models
                    </h3>
                    <span className="text-[10px] text-[#14B8A6] font-mono font-semibold block truncate">
                      {skybeakSub.label}
                    </span>
                  </div>
                </div>
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    skybeakSub.active
                      ? isLightTheme
                        ? "bg-[#14213D]"
                        : "bg-[#14B8A6]"
                      : "bg-[#F1F5F9]/25"
                  }`}
                />
              </div>
              {loading && !snapshot ? (
                <div className="space-y-2" aria-hidden="true">
                  <span className="codos-skel h-3.5 w-full" />
                  <span className="codos-skel h-3.5 w-3/4" />
                </div>
              ) : (
                <p className="text-xs text-[#F1F5F9]/75 leading-relaxed">
                  {snapshot?.skybeak
                    ? `${fmtInt(snapshot.skybeak.models.length)} model${snapshot.skybeak.models.length === 1 ? "" : "s"} · ${fmtInt(snapshot.skybeak.recordedRequests)} requests in the last 30 days.`
                    : "Configure custom RAG models grounded on your documents and databases."}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSelectTab("llm")}
              className="codos-cta-btn w-full py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0F172A] text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>Open SkyBeak AI</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* API Marketplace */}
          <div className={`p-5 rounded-2xl border space-y-4 flex flex-col justify-between ${cardSurface}`}>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#14B8A6]/15 text-[#14B8A6] flex items-center justify-center border border-[#14B8A6]/25 shrink-0">
                    <Boxes className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#F1F5F9] truncate">
                      API Marketplace
                    </h3>
                    <span className="text-[10px] text-[#14B8A6] font-mono font-semibold block truncate">
                      {balances?.prepaidCents == null
                        ? "Prepaid balance not set"
                        : `${fmtUsd(balances.prepaidCents)} prepaid`}
                    </span>
                  </div>
                </div>
              </div>
              {loading && !snapshot ? (
                <div className="space-y-2" aria-hidden="true">
                  <span className="codos-skel h-3.5 w-full" />
                  <span className="codos-skel h-3.5 w-3/4" />
                </div>
              ) : (
                <p className="text-xs text-[#F1F5F9]/75 leading-relaxed">
                  {snapshot?.marketplace
                    ? `${fmtInt(snapshot.marketplace.recordedRequests)} request${snapshot.marketplace.recordedRequests === 1 ? "" : "s"} across ${fmtInt(snapshot.marketplace.products.length)} consumed API${snapshot.marketplace.products.length === 1 ? "" : "s"} (30d).`
                    : "Browse official Via Codos APIs, manage keys, and monitor gateway usage."}
                </p>
              )}
            </div>
            <Link
              href="/apis"
              className="codos-cta-btn w-full py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0F172A] text-xs font-bold transition-all flex items-center justify-center gap-1.5"
            >
              <span>Browse API Marketplace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Account Alerts & Quick Links */}
      <div className={`rounded-2xl p-5 border space-y-4 ${cardSurface}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {sortedAlerts.length ? (
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#14B8A6]" />
            )}
            <h3 className="text-sm font-bold text-[#F1F5F9]">
              Account Alerts &amp; Shortcuts
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
            <button
              type="button"
              onClick={() => onSelectTab("analytics")}
              className="text-[#14B8A6] hover:underline cursor-pointer"
            >
              Usage &amp; Analytics →
            </button>
            <button
              type="button"
              onClick={() => onSelectTab("billing")}
              className="text-[#14B8A6] hover:underline cursor-pointer"
            >
              Billing &amp; Invoices →
            </button>
          </div>
        </div>

        {loading && !snapshot ? (
          <div className="space-y-2" aria-hidden="true">
            <span className="codos-skel h-10 w-full rounded-xl" />
            <span className="codos-skel h-10 w-full rounded-xl" />
          </div>
        ) : sortedAlerts.length > 0 ? (
          <ul className="space-y-2">
            {sortedAlerts.map((alert) => (
              <li
                key={`${alert.service}-${alert.severity}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-xs text-[#F1F5F9]"
              >
                <div>
                  <strong className="mr-2">{alert.serviceLabel}</strong>
                  <span className="text-[#F1F5F9]/80">{alert.message}</span>
                </div>
                <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-amber-400/20 text-amber-300">
                  {alert.severity}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-[#F1F5F9]/75">
            {error
              ? "Alerts are unavailable until account metrics finish loading."
              : "No active low-balance warnings for your configured services."}
          </p>
        )}
      </div>
    </div>
  );
}
