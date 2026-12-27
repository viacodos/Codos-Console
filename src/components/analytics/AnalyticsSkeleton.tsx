"use client";

import React from "react";

export const AnalyticsSkeleton: React.FC = () => {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading usage analytics">
      <div className="ua-grid-balances">
        {[0, 1, 2].map((i) => (
          <div key={i} className="ua-card p-5 space-y-3">
            <div className="ua-skeleton h-4 w-32" />
            <div className="ua-skeleton h-8 w-40" />
            <div className="ua-skeleton h-2 w-full" />
            <div className="ua-skeleton h-3 w-48" />
          </div>
        ))}
      </div>

      <div className="ua-card p-5 space-y-4">
        <div className="flex justify-between gap-2">
          <div className="ua-skeleton h-5 w-44" />
          <div className="ua-skeleton h-8 w-32" />
        </div>
        <div className="ua-skeleton h-44 w-full" />
      </div>

      <div className="ua-grid-split">
        <div className="ua-card p-5 space-y-3">
          <div className="ua-skeleton h-5 w-40" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="ua-skeleton h-9 w-full" />
          ))}
        </div>
        <div className="ua-card p-5 space-y-3">
          <div className="ua-skeleton h-5 w-32" />
          <div className="ua-skeleton h-20 w-full" />
        </div>
      </div>
    </div>
  );
};
