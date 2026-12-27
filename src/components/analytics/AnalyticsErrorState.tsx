"use client";

import React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

interface AnalyticsErrorStateProps {
  message: string;
  lastUpdatedLabel?: string | null;
  onRetry: () => void;
  compact?: boolean;
}

export const AnalyticsErrorState: React.FC<AnalyticsErrorStateProps> = ({
  message,
  lastUpdatedLabel,
  onRetry,
  compact = false,
}) => {
  return (
    <div
      role="alert"
      aria-live="polite"
      className={`ua-card ${compact ? "p-4" : "p-8"} flex flex-col ${
        compact ? "sm:flex-row sm:items-center sm:justify-between" : "items-center text-center"
      } gap-3`}
      style={{ borderColor: "var(--ua-bad)" }}
    >
      <div className={`flex items-start gap-3 ${compact ? "" : "flex-col items-center"}`}>
        <AlertCircle className="w-5 h-5 shrink-0" style={{ color: "var(--ua-bad)" }} aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold" style={{ color: "var(--ua-ink)" }}>
            {message}
          </p>
          {lastUpdatedLabel && (
            <p className="text-xs mt-0.5" style={{ color: "var(--ua-muted)" }}>
              Showing last successful snapshot from {lastUpdatedLabel}.
            </p>
          )}
        </div>
      </div>
      <button type="button" className="ua-control-btn shrink-0" onClick={onRetry}>
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Retry</span>
      </button>
    </div>
  );
};
