"use client";

import React, { useState } from "react";

export interface DistributionBarItem {
  label: string;
  value: number;
  color?: string;
  note?: string;
}

interface UsageDistributionChartProps {
  title: string;
  subtitle?: string;
  items: DistributionBarItem[];
  valueFormatter?: (value: number) => string;
  emptyMessage?: string;
}

export const UsageDistributionChart: React.FC<UsageDistributionChartProps> = ({
  title,
  subtitle,
  items,
  valueFormatter = (v) => v.toLocaleString("en-US"),
  emptyMessage = "No recorded distribution in this period.",
}) => {
  const [showTable, setShowTable] = useState(false);
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const maxVal = Math.max(1, ...items.map((item) => item.value));

  return (
    <div className="ua-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold" style={{ color: "var(--ua-ink)" }}>
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs mt-0.5" style={{ color: "var(--ua-muted)" }}>
              {subtitle}
            </p>
          )}
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="ua-control-btn text-xs"
            style={{ minHeight: "30px", padding: "0 10px" }}
            onClick={() => setShowTable((v) => !v)}
            aria-expanded={showTable}
          >
            {showTable ? "Hide table" : "Table"}
          </button>
        )}
      </div>

      {total === 0 ? (
        <div
          className="h-36 grid place-items-center text-xs rounded-xl text-center px-4"
          style={{ background: "var(--ua-raised)", color: "var(--ua-muted)" }}
        >
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-3" role="list" aria-label={title}>
          {items.map((item) => {
            const widthPct = Math.round((item.value / maxVal) * 100);
            const sharePct = total > 0 ? ((item.value / total) * 100).toFixed(1) : "0.0";
            return (
              <div key={item.label} className="space-y-1" role="listitem">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium" style={{ color: "var(--ua-ink)" }}>
                    {item.label}
                  </span>
                  <span className="shrink-0" style={{ color: "var(--ua-muted)" }}>
                    {valueFormatter(item.value)} ({sharePct}%)
                  </span>
                </div>
                <div
                  className="h-2.5 w-full rounded-full overflow-hidden"
                  style={{ background: "var(--ua-raised)" }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${widthPct}%`,
                      background: item.color || "var(--ua-brand-fill)",
                    }}
                    title={`${item.label}: ${valueFormatter(item.value)} (${sharePct}%)`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showTable && (
        <div className="overflow-x-auto max-h-56 overflow-y-auto rounded-xl" style={{ border: "1px solid var(--ua-line)" }}>
          <table className="w-full text-xs text-left">
            <thead style={{ background: "var(--ua-raised)", color: "var(--ua-muted)" }}>
              <tr>
                <th className="py-2 px-3 font-semibold">Category</th>
                <th className="py-2 px-3 font-semibold text-right">Value</th>
                <th className="py-2 px-3 font-semibold text-right">Share</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.label} style={{ borderTop: "1px solid var(--ua-line)" }}>
                  <td className="py-1.5 px-3">{item.label}</td>
                  <td className="py-1.5 px-3 text-right">{valueFormatter(item.value)}</td>
                  <td className="py-1.5 px-3 text-right">
                    {total > 0 ? `${((item.value / total) * 100).toFixed(1)}%` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
