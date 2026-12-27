"use client";

import React from "react";
import { Calendar } from "lucide-react";
import { AnalyticsSelect } from "./AnalyticsSelect";
import { DATE_PRESET_OPTIONS, formatLocalDateISO } from "@/lib/analytics/dateRanges";
import type { DatePreset } from "@/types/analytics";

interface AnalyticsDateRangeProps {
  preset: DatePreset;
  start: string;
  end: string;
  timezone: string;
  validationError: string | null;
  onPresetChange: (preset: DatePreset) => void;
  onCustomChange: (start: string, end: string) => void;
}

export const AnalyticsDateRange: React.FC<AnalyticsDateRangeProps> = ({
  preset,
  start,
  end,
  timezone,
  validationError,
  onPresetChange,
  onCustomChange,
}) => {
  const maxDate = formatLocalDateISO(new Date(), timezone);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <AnalyticsSelect
        ariaLabel="Date range preset"
        value={preset}
        options={DATE_PRESET_OPTIONS}
        onChange={(val) => onPresetChange(val as DatePreset)}
        icon={<Calendar className="w-3.5 h-3.5" />}
        className="min-w-[168px]"
      />

      {preset === "custom" && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="ua-custom-start">
            Start date
          </label>
          <input
            id="ua-custom-start"
            type="date"
            className="ua-control"
            value={start}
            max={end || maxDate}
            onChange={(e) => onCustomChange(e.target.value, end)}
          />
          <span className="text-xs" style={{ color: "var(--ua-muted)" }}>
            to
          </span>
          <label className="sr-only" htmlFor="ua-custom-end">
            End date
          </label>
          <input
            id="ua-custom-end"
            type="date"
            className="ua-control"
            value={end}
            min={start}
            max={maxDate}
            onChange={(e) => onCustomChange(start, e.target.value)}
          />
        </div>
      )}

      {validationError && (
        <span
          role="alert"
          className="text-xs font-medium"
          style={{ color: "var(--ua-bad)" }}
        >
          {validationError}
        </span>
      )}
    </div>
  );
};
