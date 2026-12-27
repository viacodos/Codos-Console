"use client";

import React from "react";
import { CalendarCheck, Clock, Info, PhoneCall, PhoneForwarded } from "lucide-react";
import { AnalyticsMetricCard } from "../AnalyticsMetricCard";
import { AnalyticsSelect } from "../AnalyticsSelect";
import { AnalyticsEmptyState } from "../AnalyticsEmptyState";
import { AnalyticsTable, type AnalyticsColumn } from "../AnalyticsTable";
import { UsageDistributionChart } from "../UsageDistributionChart";
import { UsageTrendChart } from "../UsageTrendChart";
import {
  formatDurationSeconds,
  formatHourLabel,
  formatInteger,
  formatMinutes,
  formatPercentRatio,
} from "@/lib/analytics/formatters";
import type { AnalyticsSnapshot, VoiceAgentRow } from "@/types/analytics";

interface VoiceAnalyticsProps {
  snapshot: AnalyticsSnapshot;
  agentId: string;
  onAgentChange: (agentId: string) => void;
  onNavigateService?: (consoleTab: "voice") => void;
}

export const VoiceAnalytics: React.FC<VoiceAnalyticsProps> = ({
  snapshot,
  agentId,
  onAgentChange,
  onNavigateService,
}) => {
  const voice = snapshot.voice;
  if (!voice) {
    return (
      <AnalyticsEmptyState
        title="Voice analytics temporarily unavailable"
        description="We could not read Call Colleague records right now. Try refreshing in a moment."
      />
    );
  }

  const columns: AnalyticsColumn<VoiceAgentRow>[] = [
    {
      key: "agentName",
      label: "Agent",
      sortValue: (r) => r.agentName,
      render: (r) => (
        <div className="flex items-center gap-2">
          <span className="font-semibold">{r.agentName}</span>
          {!r.active && (
            <span
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
              style={{ background: "var(--ua-raised)", color: "var(--ua-muted)" }}
            >
              Paused
            </span>
          )}
        </div>
      ),
    },
    {
      key: "totalCalls",
      label: "Calls",
      align: "right",
      sortValue: (r) => r.totalCalls,
      render: (r) => formatInteger(r.totalCalls, "0"),
    },
    {
      key: "billedMinutes",
      label: "Billed minutes",
      align: "right",
      sortValue: (r) => r.billedMinutes,
      render: (r) => formatMinutes(r.billedMinutes, "0 min"),
    },
    {
      key: "bookedCalls",
      label: "Booked calls",
      align: "right",
      sortValue: (r) => r.bookedCalls,
      render: (r) => formatInteger(r.bookedCalls, "0"),
    },
    {
      key: "bookingConversion",
      label: "Conversion",
      align: "right",
      sortValue: (r) => r.bookingConversion,
      render: (r) => formatPercentRatio(r.bookingConversion),
    },
    {
      key: "manage",
      label: "Manage",
      align: "right",
      render: () =>
        onNavigateService ? (
          <button
            type="button"
            className="font-semibold cursor-pointer hover:underline"
            style={{ color: "var(--ua-brand)" }}
            onClick={() => onNavigateService("voice")}
          >
            Open agent
          </button>
        ) : (
          "—"
        ),
    },
  ];

  const hasDirectionCoverage =
    voice.directionCoverage !== null &&
    voice.directionCoverage.status !== "unavailable";

  return (
    <div className="space-y-6">
      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="ua-voice-agent-filter" style={{ color: "var(--ua-muted)" }}>
            Agent
          </label>
          <AnalyticsSelect
            id="ua-voice-agent-filter"
            ariaLabel="Filter by voice agent"
            value={agentId}
            onChange={onAgentChange}
            options={[
              { value: "", label: "All agents" },
              ...voice.agents.map((ag) => ({ value: ag.id, label: ag.name })),
            ]}
            className="min-w-[190px]"
          />
        </div>

        <div className="text-xs" style={{ color: "var(--ua-muted)" }}>
          Shared remaining balance:{" "}
          <strong style={{ color: "var(--ua-ink)" }}>
            {formatMinutes(snapshot.balances.minutes)}
          </strong>
        </div>
      </div>

      {/* Notices */}
      {voice.archivedNote && (
        <div
          className="rounded-xl p-3.5 text-xs flex items-start gap-2.5"
          style={{ background: "var(--ua-raised)", border: "1px solid var(--ua-line)", color: "var(--ua-muted)" }}
        >
          <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--ua-brand)" }} aria-hidden="true" />
          <span>
            {voice.archivedNote} Archived minutes in selected period:{" "}
            <strong style={{ color: "var(--ua-ink)" }}>
              {formatMinutes(voice.archivedMinutesInPeriod, "0 min")}
            </strong>{" "}
            (total archived: {formatMinutes(voice.archivedMinutesTotal, "0 min")}).
          </span>
        </div>
      )}

      {voice.directionCoverage && voice.directionCoverage.status === "partial" && (
        <div
          className="rounded-xl p-3.5 text-xs flex items-start gap-2.5"
          style={{ background: "var(--ua-warn-bg)", border: "1px solid var(--ua-warn)", color: "var(--ua-ink)" }}
        >
          <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--ua-warn)" }} aria-hidden="true" />
          <span>
            Direction and transfer outcome tracking covers{" "}
            <strong>{voice.directionCoverage.coveredStart}</strong> to{" "}
            <strong>{voice.directionCoverage.coveredEnd}</strong>. Rates exclude earlier uncovered dates.
          </span>
        </div>
      )}

      {/* Primary KPIs */}
      <div className="ua-grid-kpis">
        <AnalyticsMetricCard
          label="Total real calls"
          value={formatInteger(voice.totalCalls, "0")}
          subtext={
            voice.simulatedExcludedCount > 0
              ? `${voice.simulatedExcludedCount} simulated calls excluded`
              : "Simulated calls excluded"
          }
          icon={<PhoneCall className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="Billed minutes"
          value={formatMinutes(voice.billedMinutes, "0 min")}
          subtext="Rounded per call; missed/failed excluded"
          icon={<Clock className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="Mean valid duration"
          value={formatDurationSeconds(voice.averageDurationSeconds)}
          badge={voice.estimatedDurationCalls > 0 ? "Includes estimates" : undefined}
          subtext={
            voice.estimatedDurationCalls > 0
              ? `${voice.estimatedDurationCalls} calls use default 1m 00s duration`
              : "Calculated from calls with valid duration"
          }
        />
        <AnalyticsMetricCard
          label="Booked calls"
          value={formatInteger(voice.bookedCalls, "0")}
          subtext={`Booking conversion: ${formatPercentRatio(voice.bookingConversion)}`}
          icon={<CalendarCheck className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="Recorded transfers"
          value={formatInteger(voice.transferredCalls, "0")}
          subtext="Based on recorded call classifications"
          icon={<PhoneForwarded className="w-4 h-4" />}
        />
        <AnalyticsMetricCard
          label="Appointments (independent)"
          value={formatInteger(voice.appointmentsCount, "0")}
          subtext={voice.appointmentsNote}
        />
      </div>

      {/* Milestone 2 direction & transfer metrics */}
      {hasDirectionCoverage && (
        <div className="ua-grid-kpis">
          <AnalyticsMetricCard
            label="Inbound / Outbound"
            value={`${formatInteger(voice.inboundCalls, "0")} / ${formatInteger(voice.outboundCalls, "0")}`}
            subtext={`Unknown direction: ${formatInteger(voice.unknownDirectionCalls, "0")}`}
          />
          <AnalyticsMetricCard
            label="Inbound answer rate"
            value={formatPercentRatio(voice.answerRate)}
            subtext={`Confirmed answered: ${formatInteger(voice.confirmedAnsweredInboundCalls, "0")} · Unknown: ${formatInteger(voice.unknownInboundOutcomeCalls, "0")}`}
          />
          <AnalyticsMetricCard
            label="Inbound missed rate"
            value={formatPercentRatio(voice.missedRate)}
            subtext={`Confirmed missed: ${formatInteger(voice.confirmedMissedInboundCalls, "0")}`}
          />
          <AnalyticsMetricCard
            label="Transfer completion rate"
            value={formatPercentRatio(voice.transferCompletionRate)}
            subtext={`Completed: ${formatInteger(voice.transferCompletedCalls, "0")} / Attempted: ${formatInteger(voice.transferAttemptedCalls, "0")}`}
          />
        </div>
      )}

      {voice.totalCalls === 0 ? (
        <AnalyticsEmptyState
          title="No voice calls in this period"
          description="No real calls matched your selected dates and agent filter."
          actionLabel={onNavigateService ? "Open Call Colleague" : undefined}
          onAction={onNavigateService ? () => onNavigateService("voice") : undefined}
        />
      ) : (
        <>
          <div className="ua-grid-two">
            <UsageTrendChart
              title="Daily calls & billed minutes"
              dates={voice.daily.map((d) => d.date)}
              series={[
                {
                  key: "calls",
                  label: "Calls",
                  color: "var(--ua-brand)",
                  values: voice.daily.map((d) => d.calls),
                },
                {
                  key: "billedMinutes",
                  label: "Billed minutes",
                  color: "var(--ua-accent-2)",
                  values: voice.daily.map((d) => d.billedMinutes),
                },
              ]}
            />
            <UsageDistributionChart
              title="Recorded call outcomes"
              subtitle="Mutually exclusive classifications"
              items={[
                { label: "Booked", value: voice.outcomes.booked, color: "var(--ua-good)" },
                { label: "Transferred", value: voice.outcomes.transferred, color: "var(--ua-accent-2)" },
                { label: "Other", value: voice.outcomes.other, color: "var(--ua-brand-fill)" },
                { label: "Unknown", value: voice.outcomes.unknown, color: "var(--ua-muted)" },
              ]}
            />
          </div>

          <UsageTrendChart
            title={
              voice.timestampBasis === "started_at"
                ? "Call activity by local start hour"
                : "Activity by local hour (recorded timestamp)"
            }
            subtitle={
              voice.timestampBasis === "started_at"
                ? `Grouped by actual call start time in ${snapshot.period.timezone}`
                : `Grouped by recorded timestamp in ${snapshot.period.timezone} until actual call starts are tracked`
            }
            mode="stacked-bar"
            dates={voice.hourlyActivity.map((h) => formatHourLabel(h.hour))}
            series={[
              {
                key: "hourlyCalls",
                label: "Calls",
                color: "var(--ua-brand-fill)",
                values: voice.hourlyActivity.map((h) => h.calls),
              },
            ]}
          />
        </>
      )}

      <AnalyticsTable
        title="Usage by agent"
        subtitle="Shared cycle allowance applies across all agents on your account"
        rows={voice.byAgent}
        rowKey={(r) => r.agentId}
        columns={columns}
        defaultSortKey="billedMinutes"
        emptyMessage="No voice agents found on this account."
      />
    </div>
  );
};
