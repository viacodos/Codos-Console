"use client";

import React from "react";
import Link from "next/link";
import { Activity, AlertTriangle, CheckCircle2, Clock, Info, Wallet } from "lucide-react";
import { AnalyticsMetricCard } from "../AnalyticsMetricCard";
import { AnalyticsSelect } from "../AnalyticsSelect";
import { AnalyticsEmptyState } from "../AnalyticsEmptyState";
import { AnalyticsTable, type AnalyticsColumn } from "../AnalyticsTable";
import { UsageDistributionChart } from "../UsageDistributionChart";
import { UsageTrendChart } from "../UsageTrendChart";
import {
  formatInteger,
  formatLatencyMs,
  formatPercentRatio,
  formatUsdCents,
} from "@/lib/analytics/formatters";
import type { AnalyticsSnapshot, MarketplaceProductRow } from "@/types/analytics";

interface MarketplaceAnalyticsProps {
  snapshot: AnalyticsSnapshot;
  productId: string;
  onProductChange: (productId: string) => void;
}

export const MarketplaceAnalytics: React.FC<MarketplaceAnalyticsProps> = ({
  snapshot,
  productId,
  onProductChange,
}) => {
  const mp = snapshot.marketplace;
  if (!mp) {
    return (
      <AnalyticsEmptyState
        title="API Marketplace analytics temporarily unavailable"
        description="We could not read gateway usage records right now. Try refreshing in a moment."
      />
    );
  }

  const hasRejectionCoverage =
    mp.rejectionCoverage !== null &&
    mp.rejectionCoverage.status !== "unavailable";

  const columns: AnalyticsColumn<MarketplaceProductRow>[] = [
    {
      key: "productName",
      label: "API product",
      sortValue: (r) => r.productName,
      render: (r) => <span className="font-semibold">{r.productName}</span>,
    },
    {
      key: "requests",
      label: "Requests",
      align: "right",
      sortValue: (r) => r.requests,
      render: (r) => formatInteger(r.requests, "0"),
    },
    {
      key: "successRate",
      label: "2xx share",
      align: "right",
      sortValue: (r) => r.successRate,
      render: (r) => formatPercentRatio(r.successRate),
    },
    {
      key: "averageLatencyMs",
      label: "Avg latency",
      align: "right",
      sortValue: (r) => r.averageLatencyMs,
      render: (r) => formatLatencyMs(r.averageLatencyMs),
    },
    {
      key: "consumedCents",
      label: "Credits consumed",
      align: "right",
      sortValue: (r) => r.consumedCents,
      render: (r) =>
        mp.ledgerAvailable ? formatUsdCents(r.consumedCents, "$0.00") : "Unavailable",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="ua-mp-product-filter" style={{ color: "var(--ua-muted)" }}>
            API product
          </label>
          <AnalyticsSelect
            id="ua-mp-product-filter"
            ariaLabel="Filter by API product"
            value={productId}
            onChange={onProductChange}
            options={[
              { value: "", label: "All consumed APIs" },
              ...mp.products.map((p) => ({ value: p.id, label: p.name })),
            ]}
            className="min-w-[200px]"
          />
        </div>

        <div className="text-xs" style={{ color: "var(--ua-muted)" }}>
          Prepaid balance:{" "}
          <strong style={{ color: "var(--ua-ink)" }}>
            {formatUsdCents(snapshot.balances.prepaidCents)}
          </strong>
        </div>
      </div>

      {!mp.ledgerAvailable && (
        <div
          className="rounded-xl p-3.5 text-xs flex items-start gap-2.5"
          style={{ background: "var(--ua-warn-bg)", border: "1px solid var(--ua-warn)", color: "var(--ua-ink)" }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--ua-warn)" }} aria-hidden="true" />
          <span>
            Credit ledger settlement data is temporarily unavailable. Request analytics remain accurate and unaffected.
          </span>
        </div>
      )}

      {mp.unattributedNote && (
        <div
          className="rounded-xl p-3.5 text-xs flex items-start gap-2.5"
          style={{ background: "var(--ua-raised)", border: "1px solid var(--ua-line)", color: "var(--ua-muted)" }}
        >
          <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--ua-brand)" }} aria-hidden="true" />
          <span>
            {mp.unattributedNote} Unattributed account-level consumption:{" "}
            <strong style={{ color: "var(--ua-ink)" }}>
              {formatUsdCents(mp.unattributedConsumedCents, "$0.00")}
            </strong>
            .
          </span>
        </div>
      )}

      <div className="ua-grid-kpis">
        <AnalyticsMetricCard
          label="Recorded requests"
          value={formatInteger(mp.recordedRequests, "0")}
          subtext="Buyer-owned keys (including revoked keys)"
          icon={<Activity className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="HTTP 2xx successes"
          value={formatInteger(mp.successfulRequests, "0")}
          subtext={`2xx share: ${formatPercentRatio(mp.successRate)}`}
          icon={<CheckCircle2 className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="4xx / 5xx errors"
          value={formatInteger(mp.failedRequests, "0")}
          subtext={`4xx: ${formatInteger(mp.clientErrorRequests, "0")} · 5xx: ${formatInteger(mp.serverErrorRequests, "0")} · Other: ${formatInteger(mp.otherStatusRequests, "0")}`}
        />
        <AnalyticsMetricCard
          label="Average valid latency"
          value={formatLatencyMs(mp.averageLatencyMs)}
          subtext={`Upstream HTTP 429: ${formatInteger(mp.upstream429Requests, "0")}`}
          icon={<Clock className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="Credits consumed"
          value={mp.ledgerAvailable ? formatUsdCents(mp.consumedCents, "$0.00") : "Unavailable"}
          subtext="Settled usage events only (excludes reserves/releases/top-ups)"
          icon={<Wallet className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="Gateway rejections (local)"
          value={hasRejectionCoverage ? formatInteger(mp.gatewayRejectionsTotal, "0") : "Awaiting tracking"}
          subtext={
            hasRejectionCoverage
              ? "Distinct from upstream HTTP 429 responses"
              : "Requires enhanced gateway rejection logging"
          }
        />
      </div>

      {mp.recordedRequests === 0 && (!mp.ledgerAvailable || !mp.consumedCents) ? (
        <div className="ua-card p-8 text-center space-y-3">
          <h3 className="text-base font-bold" style={{ color: "var(--ua-ink)" }}>
            No API Marketplace consumption in this period
          </h3>
          <p className="text-xs max-w-md mx-auto" style={{ color: "var(--ua-muted)" }}>
            Requests made using your buyer API keys will appear here with latency, status breakdowns, and settled credits.
          </p>
          <Link href="/apis" className="ua-primary-btn inline-flex">
            Explore API Marketplace
          </Link>
        </div>
      ) : (
        <>
          <div className="ua-grid-two">
            <UsageTrendChart
              title="Daily requests & response classes"
              mode="stacked-bar"
              dates={mp.daily.map((d) => d.date)}
              series={[
                {
                  key: "ok",
                  label: "2xx",
                  color: "var(--ua-good)",
                  values: mp.daily.map((d) => d.successfulRequests),
                },
                {
                  key: "4xx",
                  label: "4xx",
                  color: "var(--ua-warn)",
                  values: mp.daily.map((d) => d.clientErrorRequests),
                },
                {
                  key: "5xx",
                  label: "5xx",
                  color: "var(--ua-bad)",
                  values: mp.daily.map((d) => d.serverErrorRequests),
                },
                {
                  key: "other",
                  label: "Other",
                  color: "var(--ua-muted)",
                  values: mp.daily.map((d) => d.otherStatusRequests),
                },
              ]}
            />
            <UsageTrendChart
              title="Settled credits consumed"
              subtitle="Daily settled marketplace usage in USD"
              dates={mp.daily.map((d) => d.date)}
              valueFormatter={(v) => formatUsdCents(v)}
              series={[
                {
                  key: "credits",
                  label: "Credits (USD)",
                  color: "#f59e0b",
                  values: mp.daily.map((d) => d.consumedCents),
                },
              ]}
            />
          </div>

          <div className="ua-grid-two">
            <UsageTrendChart
              title="Average latency"
              dates={mp.daily.map((d) => d.date)}
              valueFormatter={(v) => `${Math.round(v)} ms`}
              series={[
                {
                  key: "latency",
                  label: "Latency (ms)",
                  color: "var(--ua-accent-2)",
                  values: mp.daily.map((d) => d.averageLatencyMs),
                },
              ]}
            />
            <UsageDistributionChart
              title="Most-used API products"
              items={mp.byProduct
                .filter((p) => p.requests > 0)
                .slice(0, 8)
                .map((p) => ({
                  label: p.productName,
                  value: p.requests,
                }))}
            />
          </div>
        </>
      )}

      {hasRejectionCoverage &&
        mp.rejectionsByCategory &&
        Object.keys(mp.rejectionsByCategory).length > 0 && (
          <UsageDistributionChart
            title="Gateway rejection categories"
            subtitle="Local gateway-generated rejections (excludes upstream 429s)"
            items={Object.entries(mp.rejectionsByCategory).map(([cat, count]) => ({
              label: cat,
              value: count,
              color: "var(--ua-warn)",
            }))}
          />
        )}

      <AnalyticsTable
        title="Usage by API product"
        subtitle="Raw endpoints and API keys are excluded from reports"
        rows={mp.byProduct}
        rowKey={(r) => r.productId}
        columns={columns}
        defaultSortKey="requests"
        emptyMessage="No attributable API products in this period."
      />
    </div>
  );
};
