"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { AnalyticsApiError, fetchAnalyticsSnapshot } from "@/lib/analytics/api";
import {
  detectBrowserTimezone,
  resolvePresetRange,
  validateDateRange,
} from "@/lib/analytics/dateRanges";
import type {
  AnalyticsFilters,
  AnalyticsService,
  AnalyticsSnapshot,
  ChannelFilter,
  DatePreset,
} from "@/types/analytics";

const SESSION_KEY_PREFIX = "codos_analytics_state_v1:";

function defaultFilters(): AnalyticsFilters {
  const timezone = detectBrowserTimezone();
  const range = resolvePresetRange("last_30_days", timezone);
  return {
    service: "overview",
    preset: "last_30_days",
    start: range.start,
    end: range.end,
    timezone,
    agentId: "",
    modelId: "",
    productId: "",
    channel: "all",
  };
}

function loadSessionFilters(userId: string): AnalyticsFilters {
  const fallback = defaultFilters();
  try {
    const raw = sessionStorage.getItem(SESSION_KEY_PREFIX + userId);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AnalyticsFilters>;
    const tz =
      typeof parsed.timezone === "string" && parsed.timezone.trim()
        ? parsed.timezone
        : fallback.timezone;
    const preset: DatePreset =
      parsed.preset &&
      [
        "today",
        "last_7_days",
        "last_30_days",
        "last_90_days",
        "this_month",
        "previous_month",
        "custom",
      ].includes(parsed.preset)
        ? parsed.preset
        : "last_30_days";
    const resolved =
      preset === "custom" && parsed.start && parsed.end
        ? { start: parsed.start, end: parsed.end }
        : resolvePresetRange(preset === "custom" ? "last_30_days" : preset, tz);
    const service: AnalyticsService =
      parsed.service && ["overview", "voice", "skybeak", "marketplace"].includes(parsed.service)
        ? parsed.service
        : "overview";
    const channel: ChannelFilter =
      parsed.channel && ["all", "web_chat", "external_api"].includes(parsed.channel)
        ? parsed.channel
        : "all";
    return {
      service,
      preset,
      start: resolved.start,
      end: resolved.end,
      timezone: tz,
      agentId: typeof parsed.agentId === "string" ? parsed.agentId : "",
      modelId: typeof parsed.modelId === "string" ? parsed.modelId : "",
      productId: typeof parsed.productId === "string" ? parsed.productId : "",
      channel,
    };
  } catch {
    return fallback;
  }
}

export function clearAnalyticsSessionState() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(SESSION_KEY_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // Ignore storage errors.
  }
}

function filtersKey(f: AnalyticsFilters): string {
  return JSON.stringify([
    f.service,
    f.start,
    f.end,
    f.timezone,
    f.service === "voice" ? f.agentId : "",
    f.service === "skybeak" ? f.modelId : "",
    f.service === "skybeak" ? f.channel : "all",
    f.service === "marketplace" ? f.productId : "",
  ]);
}

export function useUsageAnalytics() {
  const { user, request } = useAuth();
  const userId = user?.id ?? null;

  const [filters, setFilters] = useState<AnalyticsFilters>(() =>
    userId ? loadSessionFilters(userId) : defaultFilters()
  );
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot | null>(null);
  const [snapshotKey, setSnapshotKey] = useState<string>("");
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<AnalyticsApiError | Error | null>(null);
  const [errorKey, setErrorKey] = useState<string>("");

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<string | null>(null);
  const snapshotRef = useRef<AnalyticsSnapshot | null>(null);
  const snapshotKeyRef = useRef<string>("");

  useEffect(() => {
    snapshotRef.current = snapshot;
    snapshotKeyRef.current = snapshotKey;
  }, [snapshot, snapshotKey]);

  // Persist tab and filters within current authenticated session.
  useEffect(() => {
    if (!userId) return;
    try {
      sessionStorage.setItem(SESSION_KEY_PREFIX + userId, JSON.stringify(filters));
    } catch {
      // Ignore storage errors.
    }
  }, [userId, filters]);

  const dateValidationError = useMemo(
    () => validateDateRange(filters.start, filters.end, filters.timezone),
    [filters.start, filters.end, filters.timezone]
  );

  const currentKey = useMemo(() => filtersKey(filters), [filters]);
  const snapshotMatchesFilters = snapshot !== null && snapshotKey === currentKey;

  const loadSnapshot = useCallback(
    async (mode: "initial" | "refresh" = "initial") => {
      if (!userId || dateValidationError) return;
      const reqKey = filtersKey(filters);
      if (mode === "refresh" && inFlightRef.current === reqKey) {
        return; // Prevent duplicate concurrent refreshes for the same query.
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      inFlightRef.current = reqKey;

      const isSameFilter = snapshotKeyRef.current === reqKey && snapshotRef.current !== null;
      if (isSameFilter) {
        setRefreshing(true);
      } else {
        setLoading(true);
        setSnapshot(null);
        setSnapshotKey("");
      }
      setError(null);
      setErrorKey("");

      try {
        const data = await fetchAnalyticsSnapshot(request, filters, controller.signal);
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setSnapshotKey(reqKey);
        setLastUpdatedAt(data.generatedAt);
        // Keep app-bar ServiceBalances reconciled with this authoritative snapshot.
        window.dispatchEvent(
          new CustomEvent("codos:balances-updated", {
            detail: {
              tokens: data.balances.tokens,
              minutes: data.balances.minutes,
              prepaidCents: data.balances.prepaidCents,
            },
          })
        );
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error
            ? err
            : new Error("Unable to load analytics right now.")
        );
        setErrorKey(reqKey);
      } finally {
        if (inFlightRef.current === reqKey) {
          inFlightRef.current = null;
        }
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [userId, dateValidationError, filters, request]
  );

  // Trigger fetch whenever authenticated user or valid filter key changes.
  useEffect(() => {
    if (!userId || dateValidationError) return;
    const reqKey = filtersKey(filters);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current = reqKey;

    fetchAnalyticsSnapshot(request, filters, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setSnapshotKey(reqKey);
        setLastUpdatedAt(data.generatedAt);
        setError(null);
        setErrorKey("");
        window.dispatchEvent(
          new CustomEvent("codos:balances-updated", {
            detail: {
              tokens: data.balances.tokens,
              minutes: data.balances.minutes,
              prepaidCents: data.balances.prepaidCents,
            },
          })
        );
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error
            ? err
            : new Error("Unable to load analytics right now.")
        );
        setErrorKey(reqKey);
      })
      .finally(() => {
        if (inFlightRef.current === reqKey) {
          inFlightRef.current = null;
        }
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, currentKey, dateValidationError]);

  // Auto-refresh every 60s while tab is visible; pause when hidden.
  useEffect(() => {
    if (!userId || dateValidationError) return;
    const onTick = () => {
      if (document.visibilityState === "visible") {
        void loadSnapshot("refresh");
      }
    };
    const timer = window.setInterval(onTick, 60000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadSnapshot("refresh");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [userId, dateValidationError, loadSnapshot]);

  const setService = useCallback((service: AnalyticsService) => {
    setFilters((prev) => ({ ...prev, service }));
  }, []);

  const setPreset = useCallback((preset: DatePreset) => {
    setFilters((prev) => {
      if (preset === "custom") return { ...prev, preset };
      const range = resolvePresetRange(preset, prev.timezone);
      return { ...prev, preset, start: range.start, end: range.end };
    });
  }, []);

  const setCustomRange = useCallback((start: string, end: string) => {
    setFilters((prev) => ({ ...prev, preset: "custom", start, end }));
  }, []);

  const setAgentId = useCallback((agentId: string) => {
    setFilters((prev) => ({ ...prev, agentId }));
  }, []);

  const setModelId = useCallback((modelId: string) => {
    setFilters((prev) => ({ ...prev, modelId }));
  }, []);

  const setChannel = useCallback((channel: ChannelFilter) => {
    setFilters((prev) => ({ ...prev, channel }));
  }, []);

  const setProductId = useCallback((productId: string) => {
    setFilters((prev) => ({ ...prev, productId }));
  }, []);

  const refresh = useCallback(() => {
    void loadSnapshot("refresh");
  }, [loadSnapshot]);

  const currentError = error !== null && errorKey === currentKey ? error : null;
  const isFetchingNewKey = Boolean(
    userId && !dateValidationError && !snapshotMatchesFilters && !currentError
  );
  const effectiveLoading = loading || isFetchingNewKey;

  return {
    filters,
    dateValidationError,
    snapshot: snapshotMatchesFilters ? snapshot : null,
    lastUpdatedAt: snapshotMatchesFilters ? lastUpdatedAt : null,
    loading: effectiveLoading,
    refreshing,
    error: currentError,
    setService,
    setPreset,
    setCustomRange,
    setAgentId,
    setModelId,
    setChannel,
    setProductId,
    refresh,
  };
}
