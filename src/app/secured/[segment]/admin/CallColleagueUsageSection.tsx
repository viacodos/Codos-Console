"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, Plus, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { api } from "./adminApi";
import { AdminSelect } from "./AdminSelect";
import { KpiGridSkeleton, TableSkeleton } from "./AdminSkeletons";
import type {
  CallColleagueSubscriptionRow,
  CustomerUsageSummary,
  PlatformUsageSummary,
} from "@/components/call-colleague/types";

type CallColleagueUsageSectionProps = {
  csrf: string;
  owner: boolean;
  writesEnabled: boolean;
  refreshKey: number;
  onOpenCustomer: (userId: string) => void;
  onTopUpCustomer: (userId: string) => void;
};

const PAGE_SIZE = 10;

const USAGE_HEADERS = [
  { label: "Customer / Agent" },
  { label: "Plan" },
  { label: "Calls / Booked" },
  { label: "Minutes Used" },
  { label: "Est. Revenue", numeric: true },
  { label: "Est. Margin", numeric: true },
  { label: "Status" },
  { label: "Actions", numeric: true },
];

const SUB_HEADERS = [
  { label: "User" },
  { label: "Plan" },
  { label: "Saved Setup Draft" },
  { label: "Status" },
  { label: "Action", numeric: true },
];

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value || 0);
}

function escapeCsvCell(value: unknown) {
  const raw = String(value ?? "");
  return '"' + (/^[\s]*[=+@-]/.test(raw) ? "'" : "") + raw.replaceAll('"', '""') + '"';
}

function exportUsageCsv(rows: CustomerUsageSummary[], monthLabel: string) {
  const headers = [
    "Business Name",
    "Email",
    "Virtual Phone",
    "Plan",
    "Month",
    "Total Calls",
    "Booked Calls",
    "Conversion %",
    "Billed Minutes",
    "Effective Limit Minutes",
    "Recharge Balance Minutes",
    "Overage Minutes",
    "Est. Revenue USD",
    "Est. Wholesale Cost USD",
    "Est. Margin USD",
    "Status",
  ];
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((c) =>
      [
        c.businessName,
        c.email,
        c.virtualPhoneNumber,
        c.planLabel,
        c.month,
        c.totalCalls,
        c.bookedCalls,
        c.conversionRate,
        c.billedMinutes,
        c.effectiveLimitMinutes,
        c.rechargeMinutesBalance,
        c.overageMinutes,
        c.estimatedRevenueUsd.toFixed(2),
        c.estimatedWholesaleCostUsd.toFixed(2),
        c.estimatedMarginUsd.toFixed(2),
        c.alertLevel === "exceeded"
          ? "Over Quota"
          : c.alertLevel === "warning"
            ? "80%+ Alert"
            : c.agentActive
              ? "Healthy"
              : "Paused",
      ]
        .map(escapeCsvCell)
        .join(",")
    ),
  ];
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(
    new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" })
  );
  anchor.download = `call-colleague-usage-${monthLabel}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

function statusMeta(c: CustomerUsageSummary): {
  label: string;
  tone: "good" | "warn" | "bad" | "neutral";
} {
  if (c.alertLevel === "exceeded") return { label: "Over quota", tone: "bad" };
  if (c.alertLevel === "warning") return { label: "80%+ alert", tone: "warn" };
  if (c.agentActive) return { label: "Healthy", tone: "good" };
  return { label: "Paused", tone: "neutral" };
}

export default function CallColleagueUsageSection({
  csrf,
  owner,
  writesEnabled,
  refreshKey,
  onOpenCustomer,
  onTopUpCustomer,
}: CallColleagueUsageSectionProps) {
  const [selectedMonth, setSelectedMonth] = useState("");
  const [summary, setSummary] = useState<PlatformUsageSummary | null>(null);
  const [subscriptions, setSubscriptions] = useState<CallColleagueSubscriptionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [usagePage, setUsagePage] = useState(1);
  const [subPage, setSubPage] = useState(1);
  const [updatingSubUserId, setUpdatingSubUserId] = useState<string | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    const qs = selectedMonth ? `?month=${encodeURIComponent(selectedMonth)}` : "";
    Promise.all([
      api(`call-colleague/usage/summary${qs}`) as Promise<PlatformUsageSummary>,
      api("call-colleague/subscriptions") as Promise<{
        subscriptions: CallColleagueSubscriptionRow[];
      }>,
    ])
      .then(([usageData, subsData]) => {
        if (!active) return;
        setSummary(usageData);
        setSubscriptions(subsData.subscriptions || []);
        setError("");
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load Call Colleague usage summary."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedMonth, refreshKey, localRefresh]);

  const filteredCustomers = useMemo(() => {
    const list = summary?.customers || [];
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (c) =>
        c.businessName.toLowerCase().includes(term) ||
        c.email.toLowerCase().includes(term) ||
        c.virtualPhoneNumber.toLowerCase().includes(term) ||
        c.planLabel.toLowerCase().includes(term)
    );
  }, [summary, search]);

  const usageTotalPages = Math.max(1, Math.ceil(filteredCustomers.length / PAGE_SIZE));
  const safeUsagePage = Math.min(usagePage, usageTotalPages);
  const paginatedCustomers = filteredCustomers.slice(
    (safeUsagePage - 1) * PAGE_SIZE,
    safeUsagePage * PAGE_SIZE
  );

  const subTotalPages = Math.max(1, Math.ceil(subscriptions.length / PAGE_SIZE));
  const safeSubPage = Math.min(subPage, subTotalPages);
  const paginatedSubscriptions = subscriptions.slice(
    (safeSubPage - 1) * PAGE_SIZE,
    safeSubPage * PAGE_SIZE
  );

  const monthOptions = useMemo(() => {
    const months = summary?.availableMonths || [];
    return [
      ...months.map((m) => ({ value: m, label: m })),
      { value: "all", label: "All Time" },
    ];
  }, [summary]);

  const displayMonth =
    selectedMonth === "all" ? "All Time" : summary?.month || selectedMonth || "Current month";
  const effectiveMonthValue = selectedMonth || summary?.month || "all";

  function handleRefresh() {
    setError("");
    setNotice("");
    setLoading(true);
    setLocalRefresh((v) => v + 1);
  }

  function handleMonthChange(val: string) {
    setError("");
    setLoading(true);
    setUsagePage(1);
    setSelectedMonth(val);
  }

  async function handleToggleSubscription(sub: CallColleagueSubscriptionRow) {
    if (!owner || updatingSubUserId) return;
    const nextStatus = sub.status === "active" ? "pending_billing" : "active";
    setUpdatingSubUserId(sub.userId);
    setError("");
    setNotice("");
    try {
      const res = (await api(
        `call-colleague/subscriptions/${encodeURIComponent(sub.userId)}`,
        "PATCH",
        { status: nextStatus },
        csrf
      )) as {
        subscription?: { status: "active" | "pending_billing" };
        autoProvisioned?: {
          status?: "active" | "failed";
          alreadyProvisioned?: boolean;
          error?: string;
        } | null;
      };
      const updatedStatus = res.subscription?.status || nextStatus;
      setSubscriptions((prev) =>
        prev.map((row) =>
          row.userId === sub.userId ? { ...row, status: updatedStatus } : row
        )
      );
      if (res.autoProvisioned?.status === "failed") {
        setNotice(
          `Subscription updated to ${updatedStatus}. Auto-provisioning failed: ${
            res.autoProvisioned.error || "Check voice provider configuration."
          }`
        );
      } else if (res.autoProvisioned && !res.autoProvisioned.alreadyProvisioned) {
        setNotice(
          `Activated ${sub.fullName}'s plan and provisioned their saved draft.`
        );
      } else {
        setNotice(
          `Updated ${sub.fullName}'s Call Colleague plan to ${
            updatedStatus === "active" ? "Active" : "Pending billing"
          }.`
        );
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to update subscription status."
      );
    } finally {
      setUpdatingSubUserId(null);
    }
  }

  const totals = summary?.totals;

  return (
    <div style={{ display: "grid", gap: "20px" }}>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {loading && !summary ? (
        <KpiGridSkeleton count={4} />
      ) : totals ? (
        <div className="ops-grid">
          <section className="ops-kpi-card">
            <span className="ops-kpi-label">Active AI Agents</span>
            <strong className="ops-kpi-value">{totals.activeCustomers.toLocaleString()}</strong>
            <span className="ops-kpi-meta">
              {totals.totalCustomers.toLocaleString()} provisioned total
            </span>
          </section>
          <section className="ops-kpi-card">
            <span className="ops-kpi-label">Billed Voice Minutes</span>
            <strong className="ops-kpi-value">
              {totals.totalBilledMinutes.toLocaleString()} min
            </strong>
            <span className="ops-kpi-meta">
              {totals.totalCalls.toLocaleString()} calls ·{" "}
              {totals.totalBookedCalls.toLocaleString()} booked
            </span>
          </section>
          <section className="ops-kpi-card">
            <span className="ops-kpi-label">Est. Billing Revenue</span>
            <strong className="ops-kpi-value">
              {formatMoney(totals.totalEstimatedRevenueUsd)}
            </strong>
            <span className="ops-kpi-meta">
              Plan MRR {formatMoney(totals.totalPlanMrrUsd)}
            </span>
          </section>
          <section className="ops-kpi-card">
            <span className="ops-kpi-label">Est. Net Margin</span>
            <strong className="ops-kpi-value">
              {formatMoney(totals.totalEstimatedMarginUsd)}
            </strong>
            <span className="ops-kpi-meta">
              Wholesale cost {formatMoney(totals.totalEstimatedWholesaleCostUsd)}
            </span>
          </section>
        </div>
      ) : null}

      <section>
        <div className="ops-section-head">
          <div>
            <h3>Customer-Wise AI Agent Usage ({displayMonth})</h3>
            <small>
              Server-side Call Colleague voice usage, quota consumption, and estimated margin per customer.
            </small>
          </div>
          <div className="ops-row">
            <button
              type="button"
              disabled={filteredCustomers.length === 0}
              onClick={() => exportUsageCsv(filteredCustomers, summary?.month || "all")}
            >
              <Download size={14} aria-hidden="true" />
              Export CSV
            </button>
            <button type="button" disabled={loading} onClick={handleRefresh}>
              <RefreshCw size={14} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>

        <div className="ops-usage-toolbar">
          <div className="ops-search-wrap">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search AI agent usage"
              placeholder="Search business, email, phone, or plan…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setUsagePage(1);
              }}
            />
          </div>
          <AdminSelect
            ariaLabel="Filter usage by month"
            value={effectiveMonthValue}
            onChange={handleMonthChange}
            options={monthOptions.length ? monthOptions : [{ value: "all", label: "All Time" }]}
          />
        </div>

        {loading && !summary ? (
          <TableSkeleton
            headers={USAGE_HEADERS}
            rows={5}
            label="Loading customer AI agent usage…"
          />
        ) : filteredCustomers.length === 0 ? (
          <div className="ops-table-wrap">
            <p className="ops-table-empty">
              {search.trim()
                ? "No AI agents match your search filter."
                : "No Call Colleague agents provisioned yet."}
            </p>
          </div>
        ) : (
          <div className="ops-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer / Agent</th>
                  <th>Plan</th>
                  <th>Calls / Booked</th>
                  <th>Minutes Used</th>
                  <th className="ops-num">Est. Revenue</th>
                  <th className="ops-num">Est. Margin</th>
                  <th>Status</th>
                  <th className="ops-num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedCustomers.map((c) => {
                  const status = statusMeta(c);
                  const meterTone =
                    c.alertLevel === "exceeded"
                      ? "bad"
                      : c.alertLevel === "warning"
                        ? "warn"
                        : "good";
                  const pct = Math.max(0, Math.min(100, c.usagePct || 0));
                  return (
                    <tr key={c.tenantId}>
                      <td>
                        <div>
                          <strong>{c.businessName}</strong>
                        </div>
                        <span className="ops-cell-sub">
                          {c.email}
                          {c.virtualPhoneNumber ? ` · ${c.virtualPhoneNumber}` : ""}
                        </span>
                      </td>
                      <td>
                        <span className="ops-pill" data-tone="info">
                          {c.planLabel}
                        </span>
                      </td>
                      <td>
                        <div>
                          <strong>{c.totalCalls.toLocaleString()}</strong> /{" "}
                          {c.bookedCalls.toLocaleString()} booked
                        </div>
                        <span className="ops-cell-sub">{c.conversionRate}% conversion</span>
                      </td>
                      <td>
                        <div>
                          <strong>{c.billedMinutes.toLocaleString()}</strong> /{" "}
                          {c.effectiveLimitMinutes.toLocaleString()} min
                        </div>
                        <div className="ops-meter" aria-hidden="true">
                          <span
                            className="ops-meter-fill"
                            data-tone={meterTone}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        {c.rechargeMinutesBalance > 0 && (
                          <span className="ops-cell-sub">
                            +{c.rechargeMinutesBalance.toLocaleString()} min top-up active
                          </span>
                        )}
                      </td>
                      <td className="ops-num">
                        <div>
                          <strong>{formatMoney(c.estimatedRevenueUsd)}</strong>
                        </div>
                        <span className="ops-cell-sub">
                          {c.overageMinutes > 0
                            ? `${c.overageMinutes}m (${formatMoney(c.overageCostUsd)})`
                            : "Within quota"}
                        </span>
                      </td>
                      <td className="ops-num">
                        <div>
                          <strong>{formatMoney(c.estimatedMarginUsd)}</strong>
                        </div>
                        <span className="ops-cell-sub">
                          Cost {formatMoney(c.estimatedWholesaleCostUsd)}
                        </span>
                      </td>
                      <td>
                        <span className="ops-pill" data-tone={status.tone}>
                          {status.label}
                        </span>
                      </td>
                      <td className="ops-num">
                        {c.canOpenCustomer && c.userId ? (
                          <div className="ops-row-actions">
                            <button
                              type="button"
                              onClick={() => onOpenCustomer(c.userId!)}
                            >
                              View
                            </button>
                            {owner && writesEnabled && (
                              <button
                                type="button"
                                onClick={() => onTopUpCustomer(c.userId!)}
                              >
                                <Plus size={13} aria-hidden="true" />
                                Add minutes
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="ops-cell-sub">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filteredCustomers.length > 0 && (
          <div className="ops-pagination">
            <span>
              Showing {(safeUsagePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safeUsagePage * PAGE_SIZE, filteredCustomers.length)} of{" "}
              {filteredCustomers.length} customers
            </span>
            <div className="ops-pagination-btns">
              <button
                type="button"
                disabled={safeUsagePage <= 1}
                onClick={() => setUsagePage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safeUsagePage >= usageTotalPages}
                onClick={() => setUsagePage((p) => Math.min(usageTotalPages, p + 1))}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      <section>
        <div className="ops-section-head">
          <div>
            <h3 style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <ShieldCheck size={17} style={{ color: "var(--brand)" }} aria-hidden="true" />
              Call Colleague Subscriptions
            </h3>
            <small>
              Review pending billing and active Call Colleague customer plans and saved onboarding drafts.
            </small>
          </div>
          <span className="ops-pill" data-tone="info">
            {subscriptions.length} signups
          </span>
        </div>

        {loading && !summary ? (
          <TableSkeleton
            headers={SUB_HEADERS}
            rows={4}
            label="Loading Call Colleague subscriptions…"
          />
        ) : subscriptions.length === 0 ? (
          <div className="ops-table-wrap">
            <p className="ops-table-empty">
              No user Call Colleague plan selections recorded yet.
            </p>
          </div>
        ) : (
          <div className="ops-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Plan</th>
                  <th>Saved Setup Draft</th>
                  <th>Status</th>
                  <th className="ops-num">Action</th>
                </tr>
              </thead>
              <tbody>
                {paginatedSubscriptions.map((sub) => (
                  <tr key={sub.id}>
                    <td>
                      <div>
                        <strong>{sub.fullName}</strong>
                      </div>
                      <span className="ops-cell-sub">{sub.email}</span>
                    </td>
                    <td>
                      <span className="ops-pill" data-tone="info">
                        {sub.plan}
                      </span>
                    </td>
                    <td>
                      {sub.hasDraft ? (
                        <span>{sub.draftBusinessName || "Saved draft"}</span>
                      ) : (
                        <span className="ops-cell-sub">No draft saved</span>
                      )}
                    </td>
                    <td>
                      <span
                        className="ops-pill"
                        data-tone={sub.status === "active" ? "good" : "warn"}
                      >
                        {sub.status === "active" ? "Active" : "Pending billing"}
                      </span>
                    </td>
                    <td className="ops-num">
                      {owner ? (
                        <button
                          type="button"
                          className={
                            sub.status === "active" ? undefined : "ops-btn-primary"
                          }
                          disabled={updatingSubUserId === sub.userId}
                          onClick={() => void handleToggleSubscription(sub)}
                        >
                          {updatingSubUserId === sub.userId
                            ? "Updating…"
                            : sub.status === "active"
                              ? "Set pending"
                              : "Activate plan"}
                        </button>
                      ) : (
                        <span className="ops-cell-sub">Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {subscriptions.length > 0 && (
          <div className="ops-pagination">
            <span>
              Showing {(safeSubPage - 1) * PAGE_SIZE + 1}–
              {Math.min(safeSubPage * PAGE_SIZE, subscriptions.length)} of{" "}
              {subscriptions.length} signups
            </span>
            <div className="ops-pagination-btns">
              <button
                type="button"
                disabled={safeSubPage <= 1}
                onClick={() => setSubPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safeSubPage >= subTotalPages}
                onClick={() => setSubPage((p) => Math.min(subTotalPages, p + 1))}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
