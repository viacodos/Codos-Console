"use client";

import React from "react";
import { AlertTriangle, Bell, CheckCircle2, OctagonAlert } from "lucide-react";
import type { UsageAlertItem } from "@/types/analytics";

interface UsageAlertsProps {
  alerts: UsageAlertItem[];
  onManageNotifications: () => void;
  title?: string;
}

export const UsageAlerts: React.FC<UsageAlertsProps> = ({
  alerts,
  onManageNotifications,
  title = "Usage alerts",
}) => {
  return (
    <div className="ua-card p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4" style={{ color: "var(--ua-brand)" }} aria-hidden="true" />
          <h3 className="text-base font-semibold" style={{ color: "var(--ua-ink)" }}>
            {title}
          </h3>
        </div>
        <button
          type="button"
          className="text-xs font-semibold cursor-pointer hover:underline"
          style={{ color: "var(--ua-brand)" }}
          onClick={onManageNotifications}
        >
          Manage notifications
        </button>
      </div>

      {alerts.length === 0 ? (
        <div
          className="rounded-xl p-4 flex items-start gap-3 text-xs"
          style={{ background: "var(--ua-raised)", border: "1px solid var(--ua-line)" }}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--ua-good)" }} aria-hidden="true" />
          <div>
            <p className="font-semibold" style={{ color: "var(--ua-ink)" }}>
              No active balance warnings
            </p>
            <p className="mt-0.5" style={{ color: "var(--ua-muted)" }}>
              Configured balances are above your warning thresholds. Balances are evaluated independently of the selected date range.
            </p>
          </div>
        </div>
      ) : (
        <ul className="space-y-2.5" aria-label="Active usage warnings">
          {alerts.map((alert) => {
            const isSevere = alert.severity === "exhausted" || alert.severity === "critical";
            const bg = isSevere ? "var(--ua-bad-bg)" : "var(--ua-warn-bg)";
            const color = isSevere ? "var(--ua-bad)" : "var(--ua-warn)";
            const label =
              alert.severity === "exhausted"
                ? "Exhausted"
                : alert.severity === "critical"
                ? "Critical"
                : "Warning";
            return (
              <li
                key={alert.service}
                className="rounded-xl p-3.5 flex items-start gap-3 text-xs"
                style={{ background: bg, border: `1px solid ${color}` }}
              >
                {isSevere ? (
                  <OctagonAlert className="w-4 h-4 shrink-0 mt-0.5" style={{ color }} aria-hidden="true" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color }} aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold" style={{ color: "var(--ua-ink)" }}>
                      {alert.serviceLabel}
                    </span>
                    <span
                      className="text-[11px] font-bold uppercase px-1.5 py-0.5 rounded"
                      style={{ color }}
                    >
                      {label}
                    </span>
                    {alert.usingFallback && (
                      <span className="text-[11px]" style={{ color: "var(--ua-muted)" }}>
                        (Fallback threshold)
                      </span>
                    )}
                  </div>
                  <p className="mt-1" style={{ color: "var(--ua-ink)" }}>
                    {alert.message}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
