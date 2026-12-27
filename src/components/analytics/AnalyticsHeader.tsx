"use client";

import React from "react";
import { Download, RefreshCw } from "lucide-react";
import { AnalyticsDateRange } from "./AnalyticsDateRange";
import { formatTimestampLocal } from "@/lib/analytics/formatters";
import type { DatePreset } from "@/types/analytics";

interface AnalyticsHeaderProps {
  preset: DatePreset;
  start: string;
  end: string;
  timezone: string;
  dateValidationError: string | null;
  lastUpdatedAt: string | null;
  refreshing: boolean;
  canExport: boolean;
  onPresetChange: (preset: DatePreset) => void;
  onCustomChange: (start: string, end: string) => void;
  onExportCsv: () => void;
  onRefresh: () => void;
}

export const AnalyticsHeader: React.FC<AnalyticsHeaderProps> = ({
  preset,
  start,
  end,
  timezone,
  dateValidationError,
  lastUpdatedAt,
  refreshing,
  canExport,
  onPresetChange,
  onCustomChange,
  onExportCsv,
  onRefresh,
}) => {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ color: "var(--ua-ink)" }}>
          Usage &amp; Analytics
        </h1>
        <p className="text-sm mt-1" style={{ color: "var(--ua-muted)" }}>
          Monitor usage across your services.
        </p>
        <p className="text-xs mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1" style={{ color: "var(--ua-muted)" }}>
          <span>Reporting timezone: {timezone}</span>
          <span aria-hidden="true">·</span>
          <span>
            {lastUpdatedAt
              ? `Last updated ${formatTimestampLocal(lastUpdatedAt, timezone)}`
              : "Not yet updated"}
          </span>
          {refreshing && (
            <>
              <span aria-hidden="true">·</span>
              <span style={{ color: "var(--ua-brand)" }} role="status">
                Updating…
              </span>
            </>
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <AnalyticsDateRange
          preset={preset}
          start={start}
          end={end}
          timezone={timezone}
          validationError={dateValidationError}
          onPresetChange={onPresetChange}
          onCustomChange={onCustomChange}
        />

        <button
          type="button"
          className="ua-control-btn"
          onClick={onExportCsv}
          disabled={!canExport}
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Export CSV</span>
        </button>

        <button
          type="button"
          className="ua-control-btn"
          onClick={onRefresh}
          disabled={refreshing || Boolean(dateValidationError)}
          aria-label="Refresh analytics"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>
    </div>
  );
};
