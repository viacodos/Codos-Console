"use client";

import React from "react";

interface AnalyticsMetricCardProps {
  label: string;
  value: string;
  subtext?: string;
  badge?: string;
  icon?: React.ReactNode;
}

export const AnalyticsMetricCard: React.FC<AnalyticsMetricCardProps> = ({
  label,
  value,
  subtext,
  badge,
  icon,
}) => {
  return (
    <div className="ua-card p-5 flex flex-col justify-between gap-2">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold" style={{ color: "var(--ua-muted)" }}>
          {label}
        </span>
        {icon && (
          <span style={{ color: "var(--ua-brand)" }} aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-2xl font-bold tracking-tight" style={{ color: "var(--ua-ink)" }}>
          {value}
        </span>
        {badge && (
          <span
            className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
            style={{
              background: "var(--ua-raised)",
              color: "var(--ua-muted)",
              border: "1px solid var(--ua-line)",
            }}
          >
            {badge}
          </span>
        )}
      </div>
      {subtext && (
        <p className="text-xs leading-snug" style={{ color: "var(--ua-muted)" }}>
          {subtext}
        </p>
      )}
    </div>
  );
};
