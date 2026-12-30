"use client";

import React, { useRef, useState } from "react";
import "./analytics.css";
import { useUsageAnalytics } from "@/hooks/useUsageAnalytics";
import { downloadAnalyticsCsv } from "@/lib/analytics/exportCsv";
import { formatTimestampLocal } from "@/lib/analytics/formatters";
import { AnalyticsHeader } from "./AnalyticsHeader";
import { AnalyticsTabs } from "./AnalyticsTabs";
import { AnalyticsSkeleton } from "./AnalyticsSkeleton";
import { AnalyticsErrorState } from "./AnalyticsErrorState";
import { NotificationSettingsModal } from "./NotificationSettingsModal";
import { OverviewAnalytics } from "./tabs/OverviewAnalytics";
import { VoiceAnalytics } from "./tabs/VoiceAnalytics";
import { SkyBeakAnalytics } from "./tabs/SkyBeakAnalytics";
import { MarketplaceAnalytics } from "./tabs/MarketplaceAnalytics";

interface UsageAnalyticsDashboardProps {
  onNavigateConsoleTab?: (tab: "voice" | "llm") => void;
}

export const UsageAnalyticsDashboard: React.FC<UsageAnalyticsDashboardProps> = ({
  onNavigateConsoleTab,
}) => {
  const {
    filters,
    dateValidationError,
    snapshot,
    lastUpdatedAt,
    loading,
    refreshing,
    error,
    setService,
    setPreset,
    setCustomRange,
    setAgentId,
    setModelId,
    setChannel,
    setProductId,
    refresh,
  } = useUsageAnalytics();

  const [notifOpen, setNotifOpen] = useState(false);
  const manageBtnRef = useRef<HTMLElement | null>(null);

  const handleExportCsv = () => {
    if (!snapshot) return;
    downloadAnalyticsCsv(snapshot, filters);
  };

  return (
    <div className="analytics-root space-y-6">
      <AnalyticsHeader
        preset={filters.preset}
        start={filters.start}
        end={filters.end}
        timezone={filters.timezone}
        dateValidationError={dateValidationError}
        lastUpdatedAt={lastUpdatedAt}
        refreshing={refreshing}
        canExport={Boolean(snapshot)}
        onPresetChange={setPreset}
        onCustomChange={setCustomRange}
        onExportCsv={handleExportCsv}
        onRefresh={refresh}
      />

      <AnalyticsTabs active={filters.service} onChange={setService} />

      {error && snapshot && (
        <AnalyticsErrorState
          compact
          message={error.message}
          lastUpdatedLabel={
            lastUpdatedAt ? formatTimestampLocal(lastUpdatedAt, filters.timezone) : null
          }
          onRetry={refresh}
        />
      )}

      <div
        role="tabpanel"
        id={`ua-panel-${filters.service}`}
        aria-labelledby={`ua-tab-${filters.service}`}
      >
        {loading && !snapshot ? (
          <AnalyticsSkeleton service={filters.service} />
        ) : error && !snapshot ? (
          <AnalyticsErrorState message={error.message} onRetry={refresh} />
        ) : snapshot ? (
          <>
            {filters.service === "overview" && (
              <OverviewAnalytics
                snapshot={snapshot}
                onSelectService={setService}
                onManageNotifications={() => {
                  manageBtnRef.current = document.activeElement as HTMLElement | null;
                  setNotifOpen(true);
                }}
              />
            )}
            {filters.service === "voice" && (
              <VoiceAnalytics
                snapshot={snapshot}
                agentId={filters.agentId}
                onAgentChange={setAgentId}
                onNavigateService={
                  onNavigateConsoleTab ? () => onNavigateConsoleTab("voice") : undefined
                }
              />
            )}
            {filters.service === "skybeak" && (
              <SkyBeakAnalytics
                snapshot={snapshot}
                modelId={filters.modelId}
                channel={filters.channel}
                onModelChange={setModelId}
                onChannelChange={setChannel}
                onNavigateService={
                  onNavigateConsoleTab ? () => onNavigateConsoleTab("llm") : undefined
                }
              />
            )}
            {filters.service === "marketplace" && (
              <MarketplaceAnalytics
                snapshot={snapshot}
                productId={filters.productId}
                onProductChange={setProductId}
              />
            )}
          </>
        ) : null}
      </div>

      {notifOpen && (
        <NotificationSettingsModal
          open={notifOpen}
          onClose={() => setNotifOpen(false)}
          onSaved={refresh}
          returnFocusRef={manageBtnRef}
        />
      )}
    </div>
  );
};
