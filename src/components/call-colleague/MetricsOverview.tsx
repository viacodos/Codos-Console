"use client";

import { OverviewSkeleton } from "./OverviewSkeleton";
import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { PhoneIncoming, CheckCircle2, CalendarCheck, Clock, DollarSign, TrendingUp, Plus, AlertCircle } from "lucide-react";
import { ActivityChart } from "./ActivityChart";
import { api } from "./hooks";
import { useAdminStore } from "./CallColleagueContext";
import { BillingCycle, CustomerUsageSummary, MinuteRechargeEntry, PlanTier } from "./types";
import { RECHARGE_PACKS } from "./industryTemplates";
import { Card, Button, Badge, Select, Modal, cn } from "./ui";

const PLAN_QUOTA_CONFIG: Record<
  PlanTier,
  {
    label: string;
    monthlyPrice: number;
    annualMonthlyPrice: number;
    limitMinutes: number;
    overageRate: number;
  }
> = {
  starter: {
    label: "Starter Plan",
    monthlyPrice: 99,
    annualMonthlyPrice: 84,
    limitMinutes: 350,
    overageRate: 0.3,
  },
  growth: {
    label: "Growth Plan",
    monthlyPrice: 199,
    annualMonthlyPrice: 169,
    limitMinutes: 900,
    overageRate: 0.25,
  },
  enterprise: {
    label: "Pro Enterprise Plan",
    monthlyPrice: 399,
    annualMonthlyPrice: 339,
    limitMinutes: 2000,
    overageRate: 0.22,
  },
};

const RECHARGE_STORAGE_KEY = "cc_recharge_minutes_v1";

function parseCallDurationSeconds(raw: string): number {
  if (!raw) return 60;
  const trimmed = raw.trim().toLowerCase();
  const colonMatch = trimmed.match(/^(\d+):(\d{1,2})$/);
  if (colonMatch) {
    return (
      parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10)
    );
  }
  const minMatch = trimmed.match(/(\d+)\s*m/);
  const secMatch = trimmed.match(/(\d+)\s*s/);
  if (minMatch || secMatch) {
    const mins = minMatch ? parseInt(minMatch[1], 10) : 0;
    const secs = secMatch ? parseInt(secMatch[1], 10) : 0;
    return mins * 60 + secs;
  }
  const num = parseFloat(trimmed);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 60) : 60;
}

export const MetricsOverview: React.FC = () => {
  const { isAuthenticated: isCodosAuthenticated, user: authUser } = useAuth();
  const { user, callLogs, appointments, setAdminPlanTier, updateUser, refreshActivity } =
    useAdminStore();

  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");
  const [reload, setReload] = useState(0);
  const [usageError, setUsageError] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<string>("current");
  const [serverUsage, setServerUsage] = useState<CustomerUsageSummary | null>(
    null
  );
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [recharges, setRecharges] = useState<MinuteRechargeEntry[]>([]);
  const [selfRechargeEnabled, setSelfRechargeEnabled] = useState<boolean>(false);
  const [isRecharging, setIsRecharging] = useState(false);
  const [rechargeModalOpen, setRechargeModalOpen] = useState(false);
  const [rechargeToast, setRechargeToast] = useState<string | null>(null);
  const [rechargeByAgent, setRechargeByAgent] = useState<
    Record<string, number>
  >(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(RECHARGE_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, number>;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });

  const userId = user?.id;
  const isRealTenant = Boolean(
    isCodosAuthenticated &&
      userId &&
      !userId.startsWith("ag_demo_") &&
      userId !== "usr_demo_01"
  );

  useEffect(() => {
    if (!isRealTenant || !userId) return;
    let cancelled = false;
    api
      .getAgentUsage(
        userId,
        selectedMonth === "current" ? undefined : selectedMonth
      )
      .then((res) => {
        if (cancelled) return;
        setUsageError(false);
        setServerUsage(res.usage);
        setAvailableMonths(res.availableMonths || []);
        setRecharges(res.recharges || []);
        setSelfRechargeEnabled(Boolean(res.selfRechargeEnabled));
      })
      .catch(() => {
        if (!cancelled) setUsageError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isRealTenant, userId, selectedMonth, callLogs.length, user?.planTier, reload]);

  const canSelfRecharge =
    !isRealTenant ||
    authUser?.role === "admin" ||
    selfRechargeEnabled;
  const canPreviewPlanPricing = !isRealTenant || authUser?.role === "admin";

  const activeServerUsage =
    isRealTenant && serverUsage && serverUsage.tenantId === userId
      ? serverUsage
      : null;

  const fallbackTotalCalls = callLogs.length;
  const fallbackBookedCalls = callLogs.filter(
    (c) => c.status === "booked"
  ).length;
  const fallbackTotalTalkSeconds = callLogs.reduce(
    (acc, c) => acc + parseCallDurationSeconds(c.duration),
    0
  );
  const fallbackBilledMinutes = callLogs.reduce(
    (acc, c) =>
      acc + Math.max(1, Math.ceil(parseCallDurationSeconds(c.duration) / 60)),
    0
  );
  const confirmedAppointments = appointments.filter(
    (a) => a.status !== "cancelled"
  );
  const fallbackEstimatedRevenue = confirmedAppointments.reduce(
    (acc, curr) => acc + curr.price,
    0
  );

  const totalCalls = activeServerUsage
    ? activeServerUsage.totalCalls
    : fallbackTotalCalls;
  const conversionRate = activeServerUsage
    ? activeServerUsage.conversionRate
    : fallbackTotalCalls > 0
      ? Math.round((fallbackBookedCalls / fallbackTotalCalls) * 100)
      : 0;
  const exactTalkMinutes = activeServerUsage
    ? activeServerUsage.exactTalkMinutes
    : Number((fallbackTotalTalkSeconds / 60).toFixed(1));
  const billedVoiceMinutes = activeServerUsage
    ? activeServerUsage.billedMinutes
    : fallbackBilledMinutes;
  const estimatedRevenue = activeServerUsage
    ? activeServerUsage.capturedBookingValueUsd
    : fallbackEstimatedRevenue;

  const activeTier: PlanTier = user?.planTier || "growth";
  const planCfg = PLAN_QUOTA_CONFIG[activeTier] || PLAN_QUOTA_CONFIG.growth;
  const agentKey = user?.id || "default";
  const account = activeServerUsage?.accountBalance;
  const extraRechargeMinutes = activeServerUsage
    ? account?.rechargeMinutesBalance ?? activeServerUsage.rechargeMinutesBalance
    : user?.rechargeMinutesBalance ?? (rechargeByAgent[agentKey] || 0);
  const usedMinutes = account?.usedMinutes ?? billedVoiceMinutes;
  const effectiveLimitMinutes = account?.effectiveLimitMinutes ?? (planCfg.limitMinutes + extraRechargeMinutes);
  const activePlanPrice =
    billingCycle === "annual"
      ? planCfg.annualMonthlyPrice
      : planCfg.monthlyPrice;

  const remainingMinutes = account?.remainingMinutes ?? Math.max(0, effectiveLimitMinutes - usedMinutes);
  const overageMinutes = account?.overageMinutes ?? Math.max(0, usedMinutes - effectiveLimitMinutes);
  const usagePct = Math.min(
    100,
    Math.round((usedMinutes / effectiveLimitMinutes) * 1000) / 10
  );

  const handleApplyRecharge = async (packId: string) => {
    const pack = RECHARGE_PACKS.find((p) => p.id === packId);
    if (!pack) return;

    if (isRealTenant && userId) {
      setIsRecharging(true);
      try {
        if (!canSelfRecharge) {
          await api.openBilling("recharge", { agentId: userId, packId });
          return;
        }
        const res = await api.rechargeAgentMinutes(userId, packId);
        updateUser({
          rechargeMinutesBalance: res.rechargeMinutesBalance,
          ...(typeof res.agentActive === "boolean"
            ? { agentActive: res.agentActive }
            : {}),
        });
        setRecharges((prev) => [res.recharge, ...prev]);
        const refreshed = await api.getAgentUsage(userId);
        setSelectedMonth("current");
        setServerUsage(refreshed.usage);
        setRechargeToast(
          `Saved +${pack.minutes} voice minutes (${pack.name} — $${pack.price}, valid 90 days) to ${
            user?.businessName || "this workspace"
          }.${res.autoResumed ? " Agent automatically resumed!" : ""}`
        );
        setTimeout(() => setRechargeToast(null), 4500);
      } catch (err) {
        setRechargeToast(
          err instanceof Error ? err.message : "Failed to save minute top-up."
        );
      } finally {
        setIsRecharging(false);
      }
      return;
    }

    setRechargeByAgent((prev) => {
      const next = {
        ...prev,
        [agentKey]: (prev[agentKey] || 0) + pack.minutes,
      };
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(
            RECHARGE_STORAGE_KEY,
            JSON.stringify(next)
          );
        } catch {
          // Non-blocking storage fallback
        }
      }
      return next;
    });
    setRechargeModalOpen(false);
    setRechargeToast(
      `Added +${pack.minutes} voice minutes (${pack.name} — $${pack.price}, valid 90 days) to ${
        user?.businessName || "this workspace"
      }.`
    );
    setTimeout(() => setRechargeToast(null), 4500);
  };

  const stats = [
    { label: "Total calls", value: totalCalls.toLocaleString(), icon: PhoneIncoming, subtext: exactTalkMinutes + " minutes of talk time" },
    { label: "Booked calls", value: (activeServerUsage?.bookedCalls ?? fallbackBookedCalls).toLocaleString(), icon: CalendarCheck, subtext: "Calls with a booking outcome" },
    { label: "Conversion", value: conversionRate + "%", icon: TrendingUp, subtext: "Share of calls booked" },
    { label: "Booking value", value: "$" + estimatedRevenue.toLocaleString(), icon: DollarSign, subtext: "Estimated service value" },
  ];

  if (isRealTenant && usageError) {
    return <p role="alert">Usage could not be loaded. <button onClick={() => setReload(value => value + 1)}>Retry</button></p>;
  }
  if (isRealTenant && !activeServerUsage) return <OverviewSkeleton />;

  return (
    <div className="space-y-4">
      <div className="cc-chart-head">
        <h2 className="text-lg font-semibold">Overview</h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="cc-caption">{isRealTenant ? (selectedMonth === "current" ? "This month" : selectedMonth === "all" ? "All time" : selectedMonth) : "Demo data"}</span>
          <Button variant="outline" size="sm" onClick={() => { setReload(n => n+1); void refreshActivity(); }}>Refresh</Button>
        </div>
      </div>
      <div className="cc-stats">
        {stats.map(({label, value, icon: Icon, subtext}) => (
          <Card key={label} className="p-5">
            <div className="flex items-center justify-between gap-2 font-medium">
              {label}<Icon size={18} color="var(--cc-brand)"/>
            </div>
            <strong>{value}</strong><p className="cc-caption">{subtext}</p>
          </Card>
        ))}
      </div>
      <div className="cc-insights">
        <ActivityChart calls={callLogs}/>
        <Card className="p-5 text-center">
          <h3>{account ? "Shared voice allowance" : "Voice usage"}</h3>
          <div className="cc-ring" role="meter" aria-label="Minutes used" aria-valuenow={usagePct}
            aria-valuemin={0} aria-valuemax={100} style={{"--usage":usagePct+"%"} as React.CSSProperties}>
            {Math.round(usagePct)}%
          </div>
          <p>{usedMinutes.toLocaleString()} / {effectiveLimitMinutes.toLocaleString()} minutes</p>
          <p className="cc-caption">{remainingMinutes.toLocaleString()} minutes left</p>
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#14B8A6]" /> Monthly Voice
                Minute Usage & Plan Quota
              </h3>
              <Badge
                variant={
                  overageMinutes > 0
                    ? "danger"
                    : usagePct >= 80
                      ? "warning"
                      : "success"
                }
              >
                {planCfg.label} (${activePlanPrice}/mo
                {billingCycle === "annual" ? " • Annual -15%" : ""})
              </Badge>
              {extraRechargeMinutes > 0 && (
                <Badge variant="info">
                  +{extraRechargeMinutes.toLocaleString()}m Top-Up
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {account ? "Shared account balance" : "Workspace balance"} - {remainingMinutes.toLocaleString()} voice minutes remaining
              {overageMinutes > 0 && " - No automatic overage charges"}
              {account && usagePct >= 80 && (
                <span role="status" className="block mt-1 text-amber-300">
                  {account.exhausted ? "Credits exhausted. Add minutes to resume service." :
                    usagePct >= 90 ? "Less than 10% of your minutes remain." : "You have used at least 80% of your minutes."}
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRealTenant && (
              <Select
                size="sm"
                aria-label="Filter billing month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                options={[
                  { value: "current", label: "Current Month" },
                  ...availableMonths.map((m) => ({ value: m, label: m })),
                  { value: "all", label: "All Time" },
                ]}
                className="min-w-[140px]"
              />
            )}
            {isRealTenant && authUser?.role !== "admin" && (
              <Button variant="outline" size="sm" onClick={() => api.openBilling("portal").catch(
                error => setRechargeToast(error.message)
              )}>
                Manage billing
              </Button>
            )}
            {canPreviewPlanPricing && (
              <>
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setBillingCycle("monthly")}
                    className={cn(
                      "px-2.5 py-1 rounded-md transition cursor-pointer",
                      billingCycle === "monthly"
                        ? "bg-slate-800 text-white"
                        : "text-slate-400 hover:text-white"
                    )}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle("annual")}
                    className={cn(
                      "px-2.5 py-1 rounded-md transition cursor-pointer",
                      billingCycle === "annual"
                        ? "bg-[#14B8A6]/20 text-[#14B8A6]"
                        : "text-slate-400 hover:text-white"
                    )}
                  >
                    Annual (-15%)
                  </button>
                </div>

                <Select
                  size="sm"
                  aria-label="Select plan tier"
                  value={activeTier}
                  onChange={(e) =>
                    setAdminPlanTier(
                      e.target.value as "starter" | "growth" | "enterprise"
                    )
                  }
                  options={[
                    { value: "starter", label: "Starter (350m)" },
                    { value: "growth", label: "Growth (900m)" },
                    { value: "enterprise", label: "Pro (2,000m)" },
                  ]}
                  className="min-w-[150px]"
                />
              </>
            )}

            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setRechargeModalOpen(true)}
              className="border-[#14B8A6]/40 text-[#14B8A6] hover:bg-[#14B8A6]/10"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Recharge Minutes</span>
            </Button>
          </div>
        </div>

        {(account?.exhausted ?? activeServerUsage?.creditLimitReached) && (
          <div className="mb-3 p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-white block">
                  Monthly Credit Limit Reached — Agent Auto-Paused to Prevent Overages
                </strong>
                <span>
                  This {account ? "account" : "workspace"} used {usedMinutes} of{" "}
                  {effectiveLimitMinutes.toLocaleString()} allocated real voice minutes. Inbound and outbound AI calls are blocked until you top up.
                </span>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => setRechargeModalOpen(true)}
              className="shrink-0"
            >
              Top-Up Minutes to Resume
            </Button>
          </div>
        )}

        {rechargeToast && (
          <div className="mb-3 p-3 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-xs text-[#2DD4BF] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
            <span>{rechargeToast}</span>
          </div>
        )}

        <div className="w-full h-3 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-500",
              overageMinutes > 0
                ? "bg-rose-500"
                : usagePct >= 80
                  ? "bg-amber-400"
                  : "bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF]"
            )}
            style={{ width: `${Math.max(usagePct, totalCalls > 0 ? 2 : 0)}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-xs">
          <span className="text-slate-300 font-semibold">
            {usedMinutes.toLocaleString()} /{" "}
            {effectiveLimitMinutes.toLocaleString()} Voice Mins Used ({usagePct}
            %)
            {extraRechargeMinutes > 0 && (
              <span className="text-slate-400 font-normal">
                {" "}
                ({planCfg.limitMinutes.toLocaleString()}m plan +{" "}
                {extraRechargeMinutes.toLocaleString()}m top-up)
              </span>
            )}
          </span>
          <span className="text-slate-400">
            Actual talk time: {exactTalkMinutes} mins across {totalCalls} call
            {totalCalls === 1 ? "" : "s"} • Est. cycle total:{" "}
            <strong className="text-white">
              ${activePlanPrice.toFixed(2)}
            </strong>
          </span>
        </div>
      </Card>

      <Modal
        isOpen={rechargeModalOpen}
        onClose={() => setRechargeModalOpen(false)}
        title="Top-Up Extra Voice Minutes"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-400 leading-relaxed">
            Add prepaid minute packs anytime you exceed your monthly quota.
            Minutes activate automatically at 100% usage and roll over for{" "}
            <strong className="text-white">90 days</strong>.
          </p>

          {!canSelfRecharge && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
              Minutes are added after payment confirmation from Polar.
            </div>
          )}

          <div className="space-y-2.5">
            {RECHARGE_PACKS.map((pack) => (
              <div
                key={pack.id}
                className="p-4 rounded-xl bg-slate-950 border border-slate-800 hover:border-[#14B8A6]/50 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white">
                      {pack.name}
                    </span>
                    <Badge variant="info">
                      +{pack.minutes} mins (~{pack.approxCalls} calls)
                    </Badge>
                    {pack.badge && <Badge variant="success">{pack.badge}</Badge>}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Effective rate{" "}
                    <strong className="text-[#14B8A6]">
                      {pack.effectiveRate}
                    </strong>{" "}
                    • {pack.description}
                  </p>
                </div>

                <Button
                  type="button"
                  size="sm"
                  isLoading={isRecharging}
                  disabled={isRecharging}
                  onClick={() => void handleApplyRecharge(pack.id)}
                  className="shrink-0"
                >
                  Add ${pack.price}
                </Button>
              </div>
            ))}
          </div>

          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 text-[11px] text-slate-400">
            <strong className="text-slate-200">
              Hard Credit-Limit Protection:
            </strong>{" "}
            When your included + top-up minutes hit 100%, your AI receptionist
            auto-pauses to prevent unexpected charges until you top up.
          </div>

          {recharges.length > 0 && (
            <div className="pt-2 border-t border-slate-800">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Recent Persisted Top-Ups
              </p>
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {recharges.slice(0, 5).map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between text-[11px] px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800"
                  >
                    <span className="text-slate-200 font-medium">
                      {r.packName} (+{r.minutes}m)
                    </span>
                    <span className="text-slate-400">
                      ${r.priceUsd.toFixed(2)} • Exp{" "}
                      {r.expiresAt ? r.expiresAt.slice(0, 10) : "90d"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
