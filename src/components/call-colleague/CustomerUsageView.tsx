"use client";

import React, { useState, useEffect } from "react";
import { CheckCircle2, Building2, Clock, DollarSign, TrendingUp, Search, User, RefreshCw, Plus, ShieldCheck, AlertCircle, BarChart3, Download } from "lucide-react";
import { api } from "./hooks";
import { useAdminStore } from "./CallColleagueContext";
import { CallColleagueSubscriptionRow, CustomerUsageSummary, PlatformUsageSummary } from "./types";
import { RECHARGE_PACKS } from "./industryTemplates";
import { Card, Button, Badge, Select, Modal, Pagination, cn } from "./ui";

export const CustomerUsageView: React.FC<{ onOpenCustomer: () => void }> = ({
  onOpenCustomer,
}) => {
  const { user, selectAgent, updateUser } = useAdminStore();

  const [selectedMonth, setSelectedMonth] = useState<string>("current");
  const [searchQuery, setSearchQuery] = useState("");
  const [summary, setSummary] = useState<PlatformUsageSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rechargeTarget, setRechargeTarget] =
    useState<CustomerUsageSummary | null>(null);
  const [isRecharging, setIsRecharging] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [subscriptions, setSubscriptions] = useState<
    CallColleagueSubscriptionRow[]
  >([]);
  const [updatingSubUserId, setUpdatingSubUserId] = useState<string | null>(
    null
  );
  const [usagePage, setUsagePage] = useState(1);
  const [usagePageSize, setUsagePageSize] = useState(10);
  const [subPage, setSubPage] = useState(1);
  const [subPageSize, setSubPageSize] = useState(10);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.getPlatformUsageSummary(
        selectedMonth === "current" ? undefined : selectedMonth
      ),
      api.listCallColleagueSubscriptions().catch(() => ({ subscriptions: [] })),
    ])
      .then(([res, subRes]) => {
        if (cancelled) return;
        setSummary(res);
        setSubscriptions(subRes.subscriptions || []);
        setErrorMsg(null);
        setIsLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not load customer usage summary."
        );
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMonth, refreshNonce]);

  const customers = (summary?.customers || []).filter((c) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      c.businessName.toLowerCase().includes(q) ||
      c.virtualPhoneNumber.toLowerCase().includes(q) ||
      c.planLabel.toLowerCase().includes(q) ||
      c.industry.toLowerCase().includes(q) ||
      (c.customIndustry || "").toLowerCase().includes(q)
    );
  });

  const safeUsagePage = Math.min(
    usagePage,
    Math.max(1, Math.ceil(customers.length / usagePageSize))
  );
  const paginatedCustomers = customers.slice(
    (safeUsagePage - 1) * usagePageSize,
    safeUsagePage * usagePageSize
  );

  const safeSubPage = Math.min(
    subPage,
    Math.max(1, Math.ceil(subscriptions.length / subPageSize))
  );
  const paginatedSubscriptions = subscriptions.slice(
    (safeSubPage - 1) * subPageSize,
    safeSubPage * subPageSize
  );

  const handleToggleSubscriptionStatus = async (
    sub: CallColleagueSubscriptionRow
  ) => {
    const nextStatus = sub.status === "active" ? "pending_billing" : "active";
    setUpdatingSubUserId(sub.userId);
    setErrorMsg(null);
    try {
      const res = await api.updateCallColleagueSubscription(
        sub.userId,
        nextStatus
      );
      const autoProv = res.autoProvisioned;
      const draftConsumed = autoProv?.status === "active";
      setSubscriptions((prev) =>
        prev.map((item) =>
          item.userId === sub.userId
            ? {
                ...item,
                status: nextStatus,
                hasDraft: draftConsumed ? false : item.hasDraft,
              }
            : item
        )
      );
      if (nextStatus === "active" && autoProv?.status === "active") {
        setToastMsg(
          `Activated Call Colleague (${sub.plan}) for ${sub.fullName} and auto-published AI agent (${autoProv.virtualPhoneNumber || autoProv.agentId || "Live"}).`
        );
        setRefreshNonce((n) => n + 1);
      } else if (nextStatus === "active" && autoProv?.status === "failed") {
        setToastMsg(
          `Activated Call Colleague (${sub.plan}) for ${sub.fullName}. Auto-deploy needs attention: ${autoProv.error || "Please deploy from Step 6."}`
        );
      } else {
        setToastMsg(
          nextStatus === "active"
            ? `Activated Call Colleague (${sub.plan}) for ${sub.fullName}.`
            : `Set Call Colleague (${sub.plan}) back to pending billing for ${sub.fullName}.`
        );
      }
      setTimeout(() => setToastMsg(null), 5000);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not update subscription."
      );
    } finally {
      setUpdatingSubUserId(null);
    }
  };

  const handleQuickRecharge = async (packId: string) => {
    if (!rechargeTarget) return;
    setIsRecharging(true);
    try {
      const res = await api.rechargeAgentMinutes(
        rechargeTarget.tenantId,
        packId
      );
      if (user?.id === rechargeTarget.tenantId) {
        updateUser({
          rechargeMinutesBalance: res.rechargeMinutesBalance,
          ...(typeof res.agentActive === "boolean"
            ? { agentActive: res.agentActive }
            : {}),
        });
      }
      setToastMsg(
        `Credited +${res.recharge.minutes}m (${res.recharge.packName}) to ${rechargeTarget.businessName}.${
          res.autoResumed ? " Agent automatically resumed!" : ""
        }`
      );
      setTimeout(() => setToastMsg(null), 4000);
      setRechargeTarget(null);
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not recharge customer."
      );
    } finally {
      setIsRecharging(false);
    }
  };

  const handleExportCsv = () => {
    if (!customers.length) return;
    const headers = [
      "Customer",
      "Industry",
      "Phone",
      "Plan",
      "Active",
      "Month",
      "Calls",
      "Bookings",
      "TalkMins",
      "BilledMins",
      "QuotaMins",
      "RechargeMins",
      "OverageMins",
      "OverageUSD",
      "EstRevenueUSD",
      "EstCostUSD",
      "EstMarginUSD",
      "Status",
    ];
    const rows = customers.map((c) => [
      `"${c.businessName.replace(/"/g, '""')}"`,
      c.industry === "custom" && c.customIndustry ? c.customIndustry : c.industry,
      c.virtualPhoneNumber,
      c.planLabel,
      c.agentActive ? "Active" : "Paused",
      c.month,
      c.totalCalls,
      c.bookedCalls,
      c.exactTalkMinutes,
      c.billedMinutes,
      c.planLimitMinutes,
      c.rechargeMinutesBalance,
      c.overageMinutes,
      c.overageCostUsd.toFixed(2),
      c.estimatedRevenueUsd.toFixed(2),
      c.estimatedWholesaleCostUsd.toFixed(2),
      c.estimatedMarginUsd.toFixed(2),
      c.alertLevel,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `call-colleague-customer-usage-${summary?.month || "current"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totals = summary?.totals;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">
              Active Customers
            </span>
            <Building2 className="w-4 h-4 text-[#14B8A6]" />
          </div>
          <p className="text-2xl font-extrabold text-white">
            {totals?.activeCustomers ?? 0} / {totals?.totalCustomers ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {totals?.customersAtOrOverWarning ?? 0} at ≥80% quota
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">
              Total Billed Voice Mins
            </span>
            <Clock className="w-4 h-4 text-[#14B8A6]" />
          </div>
          <p className="text-2xl font-extrabold text-white">
            {(totals?.totalBilledMinutes ?? 0).toLocaleString()} mins
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {totals?.totalCalls ?? 0} calls •{" "}
            {(totals?.totalOverageMinutes ?? 0).toLocaleString()} overage mins
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">
              Est. Billing Revenue
            </span>
            <DollarSign className="w-4 h-4 text-amber-400" />
          </div>
          <p className="text-2xl font-extrabold text-white">
            ${(totals?.totalEstimatedRevenueUsd ?? 0).toFixed(2)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            MRR ${(totals?.totalPlanMrrUsd ?? 0).toFixed(0)} + Overage $
            {(totals?.totalOverageCostUsd ?? 0).toFixed(2)}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">
              Est. Net Margin
            </span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-extrabold text-emerald-300">
            ${(totals?.totalEstimatedMarginUsd ?? 0).toFixed(2)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Est. Vapi + Twilio cost: $
            {(totals?.totalEstimatedWholesaleCostUsd ?? 0).toFixed(2)}
          </p>
        </Card>
      </div>

      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#14B8A6]" /> Customer-Wise AI
              Agent Usage ({summary?.month || "Current Month"})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Server-side monthly call minutes, top-up balances, overages, and
              estimated wholesale margins per client.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filter customer or number..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setUsagePage(1);
                }}
                className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white focus:border-[#14B8A6] focus:outline-none w-52"
              />
            </div>

            <Select
              size="sm"
              aria-label="Select usage billing month"
              value={selectedMonth}
              onChange={(e) => {
                setIsLoading(true);
                setSelectedMonth(e.target.value);
                setUsagePage(1);
              }}
              options={[
                { value: "current", label: "Current Month" },
                ...(summary?.availableMonths || []).map((m) => ({
                  value: m,
                  label: m,
                })),
                { value: "all", label: "All Time" },
              ]}
              className="min-w-[150px]"
            />

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleExportCsv}
              disabled={customers.length === 0}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              isLoading={isLoading}
              onClick={() => {
                setIsLoading(true);
                setRefreshNonce((n) => n + 1);
              }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {toastMsg && (
          <div className="mb-4 p-3 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-xs text-[#2DD4BF] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
            <span>{toastMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {isLoading && customers.length === 0 ? (
          <p className="text-xs text-slate-400 py-8 text-center">
            Loading server-side usage metrics...
          </p>
        ) : customers.length === 0 ? (
          <p className="text-xs text-slate-400 py-8 text-center">
            No matching customer workspaces found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-3 pr-4">Customer</th>
                  <th className="py-3 pr-4">Plan</th>
                  <th className="py-3 pr-4">Calls / Booked</th>
                  <th className="py-3 pr-4 min-w-[200px]">Voice Quota Usage</th>
                  <th className="py-3 pr-4">Overage / Bill</th>
                  <th className="py-3 pr-4">Est. Cost / Margin</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {paginatedCustomers.map((c) => (
                  <tr
                    key={c.tenantId}
                    className="hover:bg-slate-900/50 transition"
                  >
                    <td className="py-3.5 pr-4">
                      <div className="font-bold text-white">
                        {c.businessName}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {c.industry === "custom" && c.customIndustry
                          ? c.customIndustry
                          : c.industry}{" "}
                        •{" "}
                        <span className="font-mono text-[#14B8A6]">
                          {c.virtualPhoneNumber}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <Badge variant="info">{c.planLabel}</Badge>
                      <div className="text-[11px] text-slate-400 mt-1">
                        ${c.monthlyPrice}/mo
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="font-semibold text-white">
                        {c.totalCalls} calls
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {c.bookedCalls} booked ({c.conversionRate}%)
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="font-semibold text-white">
                          {c.billedMinutes} / {c.effectiveLimitMinutes}m
                        </span>
                        <span className="text-slate-400">{c.usagePct}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            c.alertLevel === "exceeded"
                              ? "bg-rose-500"
                              : c.alertLevel === "warning"
                                ? "bg-amber-400"
                                : "bg-[#14B8A6]"
                          )}
                          style={{
                            width: `${Math.max(
                              c.usagePct,
                              c.billedMinutes > 0 ? 4 : 0
                            )}%`,
                          }}
                        />
                      </div>
                      {c.rechargeMinutesBalance > 0 && (
                        <span className="text-[10px] text-[#2DD4BF] mt-1 inline-block">
                          +{c.rechargeMinutesBalance}m top-up active
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="font-semibold text-white">
                        ${c.estimatedRevenueUsd.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {c.overageMinutes > 0
                          ? `${c.overageMinutes}m ($${c.overageCostUsd.toFixed(2)})`
                          : "Within quota"}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="text-emerald-300 font-semibold">
                        +${c.estimatedMarginUsd.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Cost ${c.estimatedWholesaleCostUsd.toFixed(2)}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <Badge
                        variant={
                          c.alertLevel === "exceeded"
                            ? "danger"
                            : c.alertLevel === "warning"
                              ? "warning"
                              : "success"
                        }
                      >
                        {c.alertLevel === "exceeded"
                          ? "Over Quota"
                          : c.alertLevel === "warning"
                            ? "80%+ Alert"
                            : c.agentActive
                              ? "Healthy"
                              : "Paused"}
                      </Badge>
                    </td>
                    <td className="py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            selectAgent(c.tenantId);
                            onOpenCustomer();
                          }}
                        >
                          Open
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setRechargeTarget(c)}
                        >
                          <Plus className="w-3 h-3" /> Top-Up
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={safeUsagePage}
          pageSize={usagePageSize}
          totalItems={customers.length}
          onPageChange={setUsagePage}
          onPageSizeChange={setUsagePageSize}
          itemLabel="customers"
          className="pt-4 mt-4 border-t border-slate-800/80"
        />
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#14B8A6]" /> Call Colleague
              Subscriptions (Pending Billing & Active)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Activate pending Call Colleague customer plans (manual approval or
              Polar.sh override) so users can deploy their saved Step 6 drafts.
            </p>
          </div>
          <Badge variant="info">{subscriptions.length} Signups</Badge>
        </div>

        {subscriptions.length === 0 ? (
          <p className="text-xs text-slate-400">
            No user Call Colleague plan selections recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 pr-4">User</th>
                  <th className="py-2.5 pr-4">Plan</th>
                  <th className="py-2.5 pr-4">Saved Setup Draft</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {paginatedSubscriptions.map((sub) => (
                  <tr
                    key={sub.id}
                    className="hover:bg-slate-900/50 transition"
                  >
                    <td className="py-3 pr-4">
                      <div className="font-bold text-white">{sub.fullName}</div>
                      <div className="text-[11px] text-slate-400">
                        {sub.email}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <Badge variant="info">{sub.plan}</Badge>
                    </td>
                    <td className="py-3 pr-4">
                      {sub.hasDraft ? (
                        <span className="text-slate-200 font-medium">
                          {sub.draftBusinessName || "Saved Draft"}
                        </span>
                      ) : (
                        <span className="text-slate-500">No draft saved</span>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <Badge
                        variant={
                          sub.status === "active" ? "success" : "warning"
                        }
                      >
                        {sub.status === "active"
                          ? "Active"
                          : "Pending Billing"}
                      </Badge>
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant={
                          sub.status === "active" ? "outline" : "primary"
                        }
                        isLoading={updatingSubUserId === sub.userId}
                        onClick={() => void handleToggleSubscriptionStatus(sub)}
                      >
                        {sub.status === "active"
                          ? "Set Pending"
                          : "Activate Plan"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={safeSubPage}
          pageSize={subPageSize}
          totalItems={subscriptions.length}
          onPageChange={setSubPage}
          onPageSizeChange={setSubPageSize}
          itemLabel="signups"
          className="pt-4 mt-4 border-t border-slate-800/80"
        />
      </Card>

      <Modal
        isOpen={!!rechargeTarget}
        onClose={() => setRechargeTarget(null)}
        title={`Top-Up Minutes — ${rechargeTarget?.businessName || ""}`}
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-400">
            Credits are persisted directly to PostgreSQL and roll over for 90
            days.
          </p>
          {RECHARGE_PACKS.map((pack) => (
            <div
              key={pack.id}
              className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
            >
              <div>
                <div className="text-xs font-bold text-white">
                  {pack.name} (+{pack.minutes} mins)
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {pack.effectiveRate} • {pack.description}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                isLoading={isRecharging}
                onClick={() => void handleQuickRecharge(pack.id)}
              >
                Add ${pack.price}
              </Button>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
};
