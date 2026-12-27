"use client";

import React from "react";
import { BarChart3 } from "lucide-react";

interface AnalyticsEmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const AnalyticsEmptyState: React.FC<AnalyticsEmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="ua-card p-8 text-center flex flex-col items-center gap-3">
      <div
        className="w-11 h-11 rounded-xl grid place-items-center"
        style={{ background: "var(--ua-raised)", color: "var(--ua-brand)" }}
        aria-hidden="true"
      >
        <BarChart3 className="w-5 h-5" />
      </div>
      <h3 className="text-base font-bold" style={{ color: "var(--ua-ink)" }}>
        {title}
      </h3>
      <p className="text-xs max-w-md" style={{ color: "var(--ua-muted)" }}>
        {description}
      </p>
      {actionLabel && onAction && (
        <button type="button" className="ua-primary-btn mt-1" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
};
