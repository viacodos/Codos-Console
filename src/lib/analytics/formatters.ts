export function formatInteger(value: number | null | undefined, fallback = "Unavailable"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return fallback;
  return Math.round(value).toLocaleString("en-US");
}

export function formatMinutes(value: number | null | undefined, fallback = "Not configured"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return fallback;
  return `${Math.round(value).toLocaleString("en-US")} min`;
}

export function formatTokens(value: number | null | undefined, fallback = "Not configured"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return fallback;
  return `${Math.round(value).toLocaleString("en-US")} tokens`;
}

export function formatUsdCents(cents: number | null | undefined, fallback = "Not configured"): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return fallback;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatPercentRatio(ratio: number | null | undefined, fallback = "—"): string {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return fallback;
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatDurationSeconds(seconds: number | null | undefined, fallback = "—"): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return fallback;
  const rounded = Math.max(0, Math.round(seconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export function formatLatencyMs(ms: number | null | undefined, fallback = "—"): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return fallback;
  return `${Math.round(ms).toLocaleString("en-US")} ms`;
}

export function formatShortDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatTimestampLocal(isoTimestamp: string | null | undefined, timeZone: string): string {
  if (!isoTimestamp) return "—";
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return isoTimestamp;
  try {
    return dt.toLocaleString("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return dt.toISOString();
  }
}

export function formatHourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return `${String(h).padStart(2, "0")}:00`;
}
