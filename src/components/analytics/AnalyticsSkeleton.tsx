"use client";

import React from "react";
import type { AnalyticsService } from "@/types/analytics";

const BAR_HEIGHTS = [28, 44, 34, 62, 50, 78, 56, 70, 42, 86, 60, 74];
const DIST_WIDTHS = ["82%", "64%", "48%", "32%"];
const TABLE_WIDTHS = ["w-36", "w-44", "w-32", "w-40"];

interface AnalyticsSkeletonProps {
  service?: AnalyticsService;
}

export const AnalyticsSkeleton: React.FC<AnalyticsSkeletonProps> = ({
  service = "overview",
}) => {
  if (service !== "overview") {
    return (
      <div
        className="space-y-6"
        role="status"
        aria-busy="true"
        aria-label="Loading usage analytics"
      >
        <span className="sr-only">Loading usage analytics…</span>

        {/* Filter bar */}
        <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
          <div className="flex flex-wrap items-center gap-2">
            <span className="ua-skeleton block h-9 w-48 rounded-lg" />
            {service === "skybeak" && (
              <span className="ua-skeleton block h-9 w-36 rounded-lg" />
            )}
          </div>
          <span className="ua-skeleton block h-5 w-36 rounded-md" />
        </div>

        {/* 4 KPI cards */}
        <div className="ua-grid-kpis" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="ua-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="ua-skeleton block h-3.5 w-28" />
                <span className="ua-skeleton block h-4 w-4 rounded" />
              </div>
              <span className="ua-skeleton block h-8 w-24" />
              <span className="ua-skeleton block h-3 w-36 max-w-full" />
            </div>
          ))}
        </div>

        {/* Trend + Distribution split */}
        <div className="ua-grid-two" aria-hidden="true">
          <div className="ua-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="ua-skeleton block h-5 w-40" />
              <span className="ua-skeleton block h-4 w-20" />
            </div>
            <div
              className="h-44 flex items-end gap-2 pt-3"
              style={{ borderBottom: "1px solid var(--ua-line)" }}
            >
              {BAR_HEIGHTS.map((height, idx) => (
                <span
                  key={idx}
                  className="ua-skeleton block flex-1 rounded-t-md rounded-b-none"
                  style={{ height: `${height}%` }}
                />
              ))}
            </div>
          </div>

          <div className="ua-card p-5 space-y-4">
            <span className="ua-skeleton block h-5 w-44" />
            <div className="space-y-4 pt-2">
              {DIST_WIDTHS.map((width, idx) => (
                <div key={idx} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="ua-skeleton block h-3.5 w-24" />
                    <span className="ua-skeleton block h-3.5 w-12" />
                  </div>
                  <span
                    className="ua-skeleton block h-2.5 rounded-full"
                    style={{ width }}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Breakdown table */}
        <div className="ua-card p-5 space-y-4" aria-hidden="true">
          <span className="ua-skeleton block h-5 w-48" />
          <div className="space-y-3">
            {TABLE_WIDTHS.map((w, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                style={{ borderTop: idx > 0 ? "1px solid var(--ua-line)" : undefined }}
              >
                <span className={`ua-skeleton block h-4 ${w}`} />
                <div className="flex items-center gap-4">
                  <span className="ua-skeleton block h-4 w-16" />
                  <span className="ua-skeleton block h-4 w-20" />
                  <span className="ua-skeleton block h-4 w-14" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="space-y-6"
      role="status"
      aria-busy="true"
      aria-label="Loading usage analytics"
    >
      <span className="sr-only">Loading usage analytics…</span>

      {/* 3 Service Balance cards */}
      <div className="ua-grid-balances" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="ua-card p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="ua-skeleton block h-10 w-10 rounded-xl shrink-0" />
                <div className="space-y-1.5">
                  <span className="ua-skeleton block h-4 w-28" />
                  <span className="ua-skeleton block h-3 w-36 max-w-full" />
                </div>
              </div>
              <span className="ua-skeleton block h-4 w-4 rounded" />
            </div>
            <span className="ua-skeleton block h-8 w-36" />
            <span className="ua-skeleton block h-2 w-full rounded-full" />
            <span className="ua-skeleton block h-3 w-44 max-w-full" />
          </div>
        ))}
      </div>

      {/* Full-width Trend Chart card */}
      <div className="ua-card p-5 space-y-4" aria-hidden="true">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="ua-skeleton block h-5 w-44" />
          <span className="ua-skeleton block h-9 w-40 rounded-lg" />
        </div>
        <div
          className="h-48 flex items-end gap-2.5 pt-4"
          style={{ borderBottom: "1px solid var(--ua-line)" }}
        >
          {BAR_HEIGHTS.map((height, idx) => (
            <span
              key={idx}
              className="ua-skeleton block flex-1 rounded-t-md rounded-b-none"
              style={{ height: `${height}%` }}
            />
          ))}
        </div>
      </div>

      {/* Service Breakdown + Alerts split */}
      <div className="ua-grid-split" aria-hidden="true">
        <div className="ua-card p-5 space-y-3.5">
          <span className="ua-skeleton block h-5 w-40" />
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              style={{ borderTop: i > 0 ? "1px solid var(--ua-line)" : undefined }}
            >
              <span className="ua-skeleton block h-4 w-32" />
              <div className="flex items-center gap-4">
                <span className="ua-skeleton block h-4 w-20" />
                <span className="ua-skeleton block h-4 w-20" />
                <span className="ua-skeleton block h-5 w-16 rounded-full" />
              </div>
            </div>
          ))}
        </div>
        <div className="ua-card p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="ua-skeleton block h-5 w-28" />
            <span className="ua-skeleton block h-4 w-16" />
          </div>
          <span className="ua-skeleton block h-14 w-full rounded-xl" />
          <span className="ua-skeleton block h-14 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
};
