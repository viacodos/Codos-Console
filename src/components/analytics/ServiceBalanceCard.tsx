"use client";

import React from "react";

interface ServiceBalanceCardProps {
  title: string;
  subtitle: string;
  remaining: number | null;
  remainingFormatted: string;
  allocation: number | null;
  available: boolean;
  periodContext: string;
  icon: React.ReactNode;
  onOpen?: () => void;
}

export const ServiceBalanceCard: React.FC<ServiceBalanceCardProps> = ({
  title,
  subtitle,
  remaining,
  remainingFormatted,
  allocation,
  available,
  periodContext,
  icon,
  onOpen,
}) => {
  const showProgress =
    available &&
    remaining !== null &&
    allocation !== null &&
    allocation > 0;
  const pctRemaining = showProgress
    ? Math.max(0, Math.min(100, Math.round((remaining / allocation) * 100)))
    : 0;

  let displayValue = remainingFormatted;
  let statusBadge: string | null = null;
  let statusColor = "var(--ua-muted)";

  if (!available) {
    displayValue = "Temporarily unavailable";
    statusColor = "var(--ua-warn)";
  } else if (remaining === null) {
    displayValue = "Not configured";
  } else if (remaining <= 0) {
    statusBadge = "Exhausted";
    statusColor = "var(--ua-bad)";
  }

  return (
    <div className="ua-card p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-bold" style={{ color: "var(--ua-ink)" }}>
            {title}
          </div>
          <div className="text-xs mt-0.5" style={{ color: "var(--ua-muted)" }}>
            {subtitle} · Current balance
          </div>
        </div>
        <span style={{ color: "var(--ua-brand)" }} aria-hidden="true">
          {icon}
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <div
          className="text-2xl font-bold tracking-tight"
          style={{ color: available && remaining !== null ? "var(--ua-ink)" : statusColor }}
        >
          {displayValue}
        </div>
        {statusBadge && (
          <span
            className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
            style={{ background: "var(--ua-bad-bg)", color: "var(--ua-bad)" }}
          >
            {statusBadge}
          </span>
        )}
      </div>

      {showProgress && (
        <div className="space-y-1">
          <div
            className="w-full h-2 rounded-full overflow-hidden"
            style={{ background: "var(--ua-raised)" }}
            role="progressbar"
            aria-valuenow={pctRemaining}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${title} remaining balance percentage`}
          >
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${pctRemaining}%`,
                background:
                  pctRemaining <= 5
                    ? "var(--ua-bad)"
                    : pctRemaining <= 20
                    ? "var(--ua-warn)"
                    : "var(--ua-brand-fill)",
              }}
            />
          </div>
          <div className="flex justify-between text-[11px]" style={{ color: "var(--ua-muted)" }}>
            <span>{pctRemaining}% remaining</span>
            <span>Cycle allocation: {allocation.toLocaleString("en-US")}</span>
          </div>
        </div>
      )}

      <div
        className="pt-2.5 flex items-center justify-between gap-2 text-xs"
        style={{ borderTop: "1px solid var(--ua-line)", color: "var(--ua-muted)" }}
      >
        <span className="truncate">{periodContext}</span>
        {onOpen && (
          <button
            type="button"
            className="font-semibold shrink-0 cursor-pointer hover:underline"
            style={{ color: "var(--ua-brand)" }}
            onClick={onOpen}
          >
            View
          </button>
        )}
      </div>
    </div>
  );
};
