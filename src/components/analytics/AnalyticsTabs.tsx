"use client";

import React, { useRef } from "react";
import type { AnalyticsService } from "@/types/analytics";

const TABS: Array<{ id: AnalyticsService; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "voice", label: "Call Colleague" },
  { id: "skybeak", label: "SkyBeak AI" },
  { id: "marketplace", label: "API Marketplace" },
];

interface AnalyticsTabsProps {
  active: AnalyticsService;
  onChange: (service: AnalyticsService) => void;
}

export const AnalyticsTabs: React.FC<AnalyticsTabsProps> = ({ active, onChange }) => {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: React.KeyboardEvent, index: number) => {
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex >= 0) {
      event.preventDefault();
      refs.current[nextIndex]?.focus();
      onChange(TABS[nextIndex].id);
    }
  };

  return (
    <div className="ua-tabs" role="tablist" aria-label="Analytics service sections">
      {TABS.map((tab, idx) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            type="button"
            role="tab"
            id={`ua-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`ua-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            className="ua-tab-btn"
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
};
