"use client";

import React, { useState } from "react";
import { BrainCircuit, Layers, PhoneCall } from "lucide-react";
import { ServiceBalanceCard } from "../ServiceBalanceCard";
import { AnalyticsSelect } from "../AnalyticsSelect";
import { UsageTrendChart } from "../UsageTrendChart";
import { UsageAlerts } from "../UsageAlerts";
import {
  formatInteger,
  formatMinutes,
  formatTokens,
  formatUsdCents,
} from "@/lib/analytics/formatters";
import type { AnalyticsService, AnalyticsSnapshot } from "@/types/analytics";

type OverviewMetric = "voiceMinutes" | "aiTokens" | "apiRequests" | "marketplaceCents";

const METRIC_META: Record<
  OverviewMetric,
  { label: string; color: string; formatter: (v: number) => string }
> = {
  voiceMinutes: {
    label: "Voice minutes",
    color: "var(--ua-brand)",
    formatter: (v) => `${Math.round(v).toLocaleString("en-US")} min`,
  },
  aiTokens: {
    label: "AI tokens",
    color: "var(--ua-accent-2)",
    formatter: (v) => `${Math.round(v).toLocaleString("en-US")} tokens`,
  },
  apiRequests: {
    label: "API requests",
    color: "#8b5cf6",
    formatter: (v) => Math.round(v).toLocaleString("en-US"),
  },
  marketplaceCents: {
    label: "Credits consumed",
    color: "#f59e0b",
    formatter: (v) => formatUsdCents(v),
  },
};

interface OverviewAnalyticsProps {
  snapshot: AnalyticsSnapshot;
  onSelectService: (service: AnalyticsService) => void;
  onManageNotifications: () => void;
}

export const OverviewAnalytics: React.FC<OverviewAnalyticsProps> = ({
  snapshot,
  onSelectService,
  onManageNotifications,
}) => {
  const [selectedMetric, setSelectedMetric] = useState<OverviewMetric>("voiceMinutes");
  const { balances, availability, voice, skybeak, marketplace, dailyUsage, alerts } = snapshot;

  const meta = METRIC_META[selectedMetric];
  const dates = dailyUsage.map((d) => d.date);
  const values = dailyUsage.map((d) => d[selectedMetric]);

  const serviceRows = [
    {
      service: "voice" as const,
      name: "Call Colleague",
      usage: voice ? formatMinutes(voice.billedMinutes, "0 min") : "Unavailable",
      remaining: availability.voice ? formatMinutes(balances.minutes) : "Unavailable",
      status: availability.voice ? "Active" : "Unavailable",
    },
    {
      service: "skybeak" as const,
      name: "SkyBeak AI",
      usage: skybeak ? formatTokens(skybeak.totalTokens, "0 tokens") : "Unavailable",
      remaining: availability.skybeak ? formatTokens(balances.tokens) : "Unavailable",
      status: availability.skybeak ? "Active" : "Unavailable",
    },
    {
      service: "marketplace" as const,
      name: "API Marketplace",
      usage: marketplace
        ? `${formatInteger(marketplace.recordedRequests, "0")} requests`
        : "Unavailable",
      remaining: availability.marketplace ? formatUsdCents(balances.prepaidCents) : "Unavailable",
      status: availability.marketplace ? "Active" : "Unavailable",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="ua-grid-balances">
        <ServiceBalanceCard
          title="Call Colleague"
          subtitle="Voice minutes remaining"
          remaining={balances.minutes}
          remainingFormatted={formatMinutes(balances.minutes)}
          allocation={balances.minutesAllocation}
          available={availability.voice}
          periodContext={
            voice
              ? `Period billed: ${formatMinutes(voice.billedMinutes, "0 min")}`
              : "Period activity unavailable"
          }
          icon={<PhoneCall className="w-5 h-5" />}
          onOpen={() => onSelectService("voice")}
        />
        <ServiceBalanceCard
          title="SkyBeak AI"
          subtitle="AI tokens remaining"
          remaining={balances.tokens}
          remainingFormatted={formatTokens(balances.tokens)}
          allocation={balances.tokensAllocation}
          available={availability.skybeak}
          periodContext={
            skybeak
              ? `Period consumed: ${formatTokens(skybeak.totalTokens, "0 tokens")}`
              : "Period activity unavailable"
          }
          icon={<BrainCircuit className="w-5 h-5" />}
          onOpen={() => onSelectService("skybeak")}
        />
        <ServiceBalanceCard
          title="API Marketplace"
          subtitle="Available prepaid USD"
          remaining={balances.prepaidCents}
          remainingFormatted={formatUsdCents(balances.prepaidCents)}
          allocation={null}
          available={availability.marketplace}
          periodContext={
            marketplace
              ? marketplace.ledgerAvailable
                ? `${formatUsdCents(marketplace.consumedCents, "$0.00")} · ${formatInteger(marketplace.recordedRequests, "0")} req`
                : `${formatInteger(marketplace.recordedRequests, "0")} req · Ledger unavailable`
              : "Period activity unavailable"
          }
          icon={<Layers className="w-5 h-5" />}
          onOpen={() => onSelectService("marketplace")}
        />
      </div>

      <UsageTrendChart
        title="Usage trends"
        subtitle={`Daily ${meta.label.toLowerCase()} in ${snapshot.period.timezone}`}
        dates={dates}
        series={[{ key: selectedMetric, label: meta.label, color: meta.color, values }]}
        valueFormatter={meta.formatter}
        headerRight={
          <AnalyticsSelect
            ariaLabel="Select trend metric"
            size="sm"
            align="right"
            value={selectedMetric}
            onChange={(val) => setSelectedMetric(val as OverviewMetric)}
            options={[
              { value: "voiceMinutes", label: "Voice minutes" },
              { value: "aiTokens", label: "AI tokens" },
              { value: "apiRequests", label: "API requests" },
              { value: "marketplaceCents", label: "Credits consumed" },
            ]}
          />
        }
      />

      <div className="ua-grid-split">
        <div className="ua-card overflow-hidden">
          <div className="p-5">
            <h3 className="text-base font-semibold" style={{ color: "var(--ua-ink)" }}>
              Service activity
            </h3>
            <p className="text-xs mt-0.5" style={{ color: "var(--ua-muted)" }}>
              Selected period consumption alongside current account balances
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead style={{ background: "var(--ua-raised)", color: "var(--ua-muted)" }}>
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Service</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Period usage</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Remaining balance</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {serviceRows.map((row) => (
                  <tr key={row.service} style={{ borderTop: "1px solid var(--ua-line)" }}>
                    <td className="py-3 px-4 font-semibold" style={{ color: "var(--ua-ink)" }}>
                      {row.name}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">{row.usage}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">{row.remaining}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        className="font-semibold cursor-pointer hover:underline"
                        style={{ color: "var(--ua-brand)" }}
                        onClick={() => onSelectService(row.service)}
                      >
                        Open tab
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <UsageAlerts alerts={alerts} onManageNotifications={onManageNotifications} />
      </div>
    </div>
  );
};
