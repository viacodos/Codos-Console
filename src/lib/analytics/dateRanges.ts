import type { DatePreset } from "@/types/analytics";

export const MAX_ANALYTICS_RANGE_DAYS = 366;

export const DATE_PRESET_OPTIONS: Array<{ value: DatePreset; label: string }> = [
  { value: "today", label: "Today" },
  { value: "last_7_days", label: "Last 7 days" },
  { value: "last_30_days", label: "Last 30 days" },
  { value: "last_90_days", label: "Last 90 days" },
  { value: "this_month", label: "This month" },
  { value: "previous_month", label: "Previous month" },
  { value: "custom", label: "Custom range" },
];

export function detectBrowserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim().length > 0 ? tz : "UTC";
  } catch {
    return "UTC";
  }
}

export function formatLocalDateISO(date: Date, timeZone: string): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = formatter.formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC below.
  }
  return date.toISOString().slice(0, 10);
}

function parseISODateUTC(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

function toISO(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDaysISO(iso: string, delta: number): string {
  const dt = parseISODateUTC(iso);
  if (!dt) return iso;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return toISO(dt);
}

export function calendarDaysInclusive(start: string, end: string): number {
  const s = parseISODateUTC(start);
  const e = parseISODateUTC(end);
  if (!s || !e) return 0;
  return Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
}

export function resolvePresetRange(
  preset: Exclude<DatePreset, "custom">,
  timeZone: string,
  now: Date = new Date()
): { start: string; end: string } {
  const today = formatLocalDateISO(now, timeZone);
  const todayDate = parseISODateUTC(today)!;
  switch (preset) {
    case "today":
      return { start: today, end: today };
    case "last_7_days":
      return { start: addDaysISO(today, -6), end: today };
    case "last_30_days":
      return { start: addDaysISO(today, -29), end: today };
    case "last_90_days":
      return { start: addDaysISO(today, -89), end: today };
    case "this_month": {
      const start = `${today.slice(0, 7)}-01`;
      return { start, end: today };
    }
    case "previous_month": {
      const firstOfCurrent = new Date(
        Date.UTC(todayDate.getUTCFullYear(), todayDate.getUTCMonth(), 1)
      );
      const lastOfPrev = new Date(firstOfCurrent.getTime() - 86400000);
      const firstOfPrev = new Date(
        Date.UTC(lastOfPrev.getUTCFullYear(), lastOfPrev.getUTCMonth(), 1)
      );
      return { start: toISO(firstOfPrev), end: toISO(lastOfPrev) };
    }
  }
}

export function validateDateRange(
  start: string,
  end: string,
  timeZone: string,
  now: Date = new Date()
): string | null {
  const s = parseISODateUTC(start);
  const e = parseISODateUTC(end);
  if (!s || !e) return "Choose valid start and end dates.";
  if (e.getTime() < s.getTime()) return "End date cannot be before start date.";
  const today = formatLocalDateISO(now, timeZone);
  const todayDt = parseISODateUTC(today)!;
  if (e.getTime() > todayDt.getTime()) return "Future dates are not allowed.";
  const days = calendarDaysInclusive(start, end);
  if (days > MAX_ANALYTICS_RANGE_DAYS) {
    return `Date range cannot exceed ${MAX_ANALYTICS_RANGE_DAYS} calendar days.`;
  }
  return null;
}
