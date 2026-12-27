"use client";

import React from "react";
import { Activity, BrainCircuit, Clock, Info } from "lucide-react";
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
  formatTokens,
} from "@/lib/analytics/formatters";
import type {
  AnalyticsSnapshot,
  ChannelFilter,
  SkyBeakModelRow,
} from "@/types/analytics";

interface SkyBeakAnalyticsProps {
  snapshot: AnalyticsSnapshot;
  modelId: string;
  channel: ChannelFilter;
  onModelChange: (modelId: string) => void;
  onChannelChange: (channel: ChannelFilter) => void;
  onNavigateService?: (consoleTab: "llm") => void;
}

export const SkyBeakAnalytics: React.FC<SkyBeakAnalyticsProps> = ({
  snapshot,
  modelId,
  channel,
  onModelChange,
  onChannelChange,
  onNavigateService,
}) => {
  const skybeak = snapshot.skybeak;
  if (!skybeak) {
    return (
      <AnalyticsEmptyState
        title="SkyBeak AI analytics temporarily unavailable"
        description="We could not read SkyBeak usage logs right now. Try refreshing in a moment."
      />
    );
  }

  const hasFailureCoverage =
    skybeak.failureCoverage !== null &&
    skybeak.failureCoverage.status !== "unavailable";

  const columns: AnalyticsColumn<SkyBeakModelRow>[] = [
    {
      key: "modelName",
      label: "Model",
      sortValue: (r) => r.modelName,
      render: (r) => (
        <div className="flex items-center gap-2">
          <span className="font-semibold">{r.modelName}</span>
          {r.isDeleted && (
            <span
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
              style={{ background: "var(--ua-raised)", color: "var(--ua-muted)" }}
            >
              Deleted
            </span>
          )}
        </div>
      ),
    },
    {
      key: "requests",
      label: "Requests",
      align: "right",
      sortValue: (r) => r.requests,
      render: (r) => formatInteger(r.requests, "0"),
    },
    {
      key: "inputTokens",
      label: "Input tokens",
      align: "right",
      sortValue: (r) => r.inputTokens,
      render: (r) => formatInteger(r.inputTokens, "0"),
    },
    {
      key: "outputTokens",
      label: "Output tokens",
      align: "right",
      sortValue: (r) => r.outputTokens,
      render: (r) => formatInteger(r.outputTokens, "0"),
    },
    {
      key: "totalTokens",
      label: "Total tokens",
      align: "right",
      sortValue: (r) => r.totalTokens,
      render: (r) => formatInteger(r.totalTokens, "0"),
    },
    {
      key: "averageLatencyMs",
      label: "Avg end-to-end latency",
      align: "right",
      sortValue: (r) => r.averageLatencyMs,
      render: (r) => formatLatencyMs(r.averageLatencyMs),
    },
    ...(hasFailureCoverage
      ? [
          {
            key: "successRate",
            label: "Success rate",
            align: "right" as const,
            sortValue: (r: SkyBeakModelRow) => r.successRate,
            render: (r: SkyBeakModelRow) => formatPercentRatio(r.successRate),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor="ua-sb-model-filter" style={{ color: "var(--ua-muted)" }}>
              Model
            </label>
            <AnalyticsSelect
              id="ua-sb-model-filter"
              ariaLabel="Filter by AI model"
              value={modelId}
              onChange={onModelChange}
              options={[
                { value: "", label: "All models" },
                ...skybeak.models.map((m) => ({ value: m.id, label: m.name })),
              ]}
              className="min-w-[190px]"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ua-sb-channel-filter" style={{ color: "var(--ua-muted)" }}>
              Channel
            </label>
            <AnalyticsSelect
              id="ua-sb-channel-filter"
              ariaLabel="Filter by channel"
              value={channel}
              onChange={(val) => onChannelChange(val as ChannelFilter)}
              options={[
                { value: "all", label: "All channels" },
                { value: "web_chat", label: "Web chat" },
                { value: "external_api", label: "External API" },
              ]}
              className="min-w-[155px]"
            />
          </div>
        </div>

        <div className="text-xs" style={{ color: "var(--ua-muted)" }}>
          Remaining tokens:{" "}
          <strong style={{ color: "var(--ua-ink)" }}>
            {formatTokens(snapshot.balances.tokens)}
          </strong>
        </div>
      </div>

      {skybeak.failureNote && (
        <div
          className="rounded-xl p-3.5 text-xs flex items-start gap-2.5"
          style={{
            background: skybeak.failureCoverage?.status === "partial" ? "var(--ua-warn-bg)" : "var(--ua-raised)",
            border: `1px solid ${skybeak.failureCoverage?.status === "partial" ? "var(--ua-warn)" : "var(--ua-line)"}`,
            color: "var(--ua-ink)",
          }}
        >
          <Info
            className="w-4 h-4 shrink-0 mt-0.5"
            style={{ color: skybeak.failureCoverage?.status === "partial" ? "var(--ua-warn)" : "var(--ua-brand)" }}
            aria-hidden="true"
          />
          <span>{skybeak.failureNote}</span>
        </div>
      )}

      <div className="ua-grid-kpis">
        <AnalyticsMetricCard
          label="Recorded requests"
          value={formatInteger(skybeak.recordedRequests, "0")}
          icon={<Activity className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="Prompt tokens"
          value={formatInteger(skybeak.inputTokens, "0")}
          subtext="Input tokens consumed"
        />
        <AnalyticsMetricCard
          label="Completion tokens"
          value={formatInteger(skybeak.outputTokens, "0")}
          subtext="Output tokens generated"
        />
        <AnalyticsMetricCard
          label="Total tokens"
          value={formatInteger(skybeak.totalTokens, "0")}
          icon={<BrainCircuit className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label={skybeak.latencyLabel || "Average end-to-end latency"}
          value={formatLatencyMs(skybeak.averageLatencyMs)}
          subtext="End-to-end request duration (not raw inference time)"
          icon={<Clock className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="Failure / success rate"
          value={hasFailureCoverage ? formatPercentRatio(skybeak.successRate) : "Awaiting tracking"}
          subtext={
            hasFailureCoverage
              ? `Tracked failures: ${formatInteger(skybeak.failedRequests, "0")}`
              : "Requires enhanced failure logging"
          }
        />
      </div>

      {skybeak.recordedRequests === 0 && !skybeak.failedRequests ? (
        <AnalyticsEmptyState
          title="No SkyBeak AI activity in this period"
          description="Send a chat message or API request with your configured models to see token and latency analytics."
          actionLabel={onNavigateService ? "Open AI Models" : undefined}
          onAction={onNavigateService ? () => onNavigateService("llm") : undefined}
        />
      ) : (
        <>
          <div className="ua-grid-two">
            <UsageTrendChart
              title="Input & output tokens"
              subtitle="Stacked daily token consumption"
              mode="stacked-bar"
              dates={skybeak.daily.map((d) => d.date)}
              series={[
                {
                  key: "input",
                  label: "Input tokens",
                  color: "var(--ua-brand-fill)",
                  values: skybeak.daily.map((d) => d.inputTokens),
                },
                {
                  key: "output",
                  label: "Output tokens",
                  color: "var(--ua-accent-2)",
                  values: skybeak.daily.map((d) => d.outputTokens),
                },
              ]}
            />
            <UsageTrendChart
              title="Daily requests"
              dates={skybeak.daily.map((d) => d.date)}
              series={[
                {
                  key: "requests",
                  label: "Requests",
                  color: "var(--ua-brand)",
                  values: skybeak.daily.map((d) => d.requests),
                },
              ]}
            />
          </div>

          <div className="ua-grid-two">
            <UsageDistributionChart
              title="Token distribution by model"
              items={skybeak.byModel
                .filter((m) => m.totalTokens > 0)
                .slice(0, 8)
                .map((m) => ({
                  label: m.modelName,
                  value: m.totalTokens,
                }))}
              valueFormatter={(v) => `${Math.round(v).toLocaleString("en-US")} tokens`}
            />
            <UsageTrendChart
              title="Average end-to-end latency"
              subtitle="Milliseconds per recorded request"
              dates={skybeak.daily.map((d) => d.date)}
              valueFormatter={(v) => `${Math.round(v)} ms`}
              series={[
                {
                  key: "latency",
                  label: "Avg latency (ms)",
                  color: "#f59e0b",
                  values: skybeak.daily.map((d) => d.averageLatencyMs),
                },
              ]}
            />
          </div>
        </>
      )}

      {hasFailureCoverage &&
        skybeak.failureCategories &&
        Object.keys(skybeak.failureCategories).length > 0 && (
          <UsageDistributionChart
            title="Failure categories"
            subtitle="Tracked terminal failure classifications"
            items={Object.entries(skybeak.failureCategories).map(([cat, count]) => ({
              label: cat,
              value: count,
              color: "var(--ua-bad)",
            }))}
          />
        )}

      <AnalyticsTable
        title="Usage by model"
        subtitle="Includes deleted models with attributable historical usage"
        rows={skybeak.byModel}
        rowKey={(r) => r.modelId}
        columns={columns}
        defaultSortKey="totalTokens"
        emptyMessage="No configured models or attributable usage found."
      />
    </div>
  );
};
