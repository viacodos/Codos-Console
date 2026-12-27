import type { AnalyticsFilters, AnalyticsService, AnalyticsSnapshot } from "@/types/analytics";

const SERVICE_SLUGS: Record<AnalyticsService, string> = {
  overview: "overview",
  voice: "call-colleague",
  skybeak: "skybeak",
  marketplace: "marketplace",
};

export function buildCsvFilename(service: AnalyticsService, start: string, end: string): string {
  const slug = SERVICE_SLUGS[service] || "overview";
  const safeStart = /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : "start";
  const safeEnd = /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : "end";
  return `codos-${slug}-${safeStart}-${safeEnd}.csv`;
}

/**
 * Neutralize spreadsheet formulas in untrusted text while keeping legitimate numbers numeric.
 * Strips leading ASCII whitespace and control chars (0x00..0x20) when testing the trigger prefix.
 */
export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  let text = String(value);
  const trimmedLeading = text.replace(/^[\x00-\x20]+/, "");
  const startsWithDanger =
    /^[=+\-@]/.test(trimmedLeading) || /^[\t\r]/.test(text);
  if (startsWithDanger) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text) || startsWithDanger) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function padRows(rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 1);
  return rows
    .map((row) => {
      const padded = row.slice();
      while (padded.length < width) padded.push("");
      return padded.map((cell) => sanitizeCsvCell(cell)).join(",");
    })
    .join("\r\n");
}

function coverageNote(snapshot: AnalyticsSnapshot): string {
  const parts: string[] = [];
  parts.push(
    snapshot.coverage.voiceDirection
      ? "voiceDirection=covered"
      : "voiceDirection=awaiting_tracking"
  );
  parts.push(
    snapshot.coverage.skybeakFailures
      ? "skybeakFailures=covered"
      : "skybeakFailures=awaiting_tracking"
  );
  parts.push(
    snapshot.coverage.gatewayRejections
      ? "gatewayRejections=covered"
      : "gatewayRejections=awaiting_tracking"
  );
  return parts.join("; ");
}

export function buildAnalyticsCsv(snapshot: AnalyticsSnapshot, filters: AnalyticsFilters): string {
  const rows: Array<Array<string | number | boolean | null | undefined>> = [
    ["Report", `Codos Console - Usage & Analytics (${snapshot.service})`],
    ["Period start", snapshot.period.start],
    ["Period end", snapshot.period.end],
    ["Timezone", snapshot.period.timezone],
    ["Generated at (UTC)", snapshot.generatedAt],
    ["Balances snapshot at (UTC)", snapshot.balancesSnapshotAt],
    [
      "Active filters",
      [
        filters.agentId ? `agent_id=${filters.agentId}` : null,
        filters.modelId ? `model_id=${filters.modelId}` : null,
        filters.channel && filters.channel !== "all" ? `channel=${filters.channel}` : null,
        filters.productId ? `product_id=${filters.productId}` : null,
      ]
        .filter(Boolean)
        .join("; ") || "none",
    ],
    ["Coverage", coverageNote(snapshot)],
    ["Note", "Current balances are point-in-time snapshots independent of the selected date range."],
    [],
    ["Current Balances Snapshot", "Value", "Unit", "Allocation", "Snapshot At (UTC)"],
    ["Call Colleague remaining", snapshot.balances.minutes, "minutes", snapshot.balances.minutesAllocation, snapshot.balancesSnapshotAt],
    ["SkyBeak AI remaining", snapshot.balances.tokens, "tokens", snapshot.balances.tokensAllocation, snapshot.balancesSnapshotAt],
    ["API Marketplace available", snapshot.balances.prepaidCents, "cents", null, snapshot.balancesSnapshotAt],
    [],
  ];

  if (snapshot.service === "overview") {
    rows.push(["Daily Usage", "Voice Billed Minutes", "AI Tokens", "API Requests", "Marketplace Credits (cents)"]);
    for (const d of snapshot.dailyUsage) {
      rows.push([d.date, d.voiceMinutes, d.aiTokens, d.apiRequests, d.marketplaceCents]);
    }
    rows.push([]);
    rows.push(["Service Summary", "Period Usage", "Unit", "Remaining Balance", "Status"]);
    rows.push([
      "Call Colleague",
      snapshot.voice ? snapshot.voice.billedMinutes : null,
      "minutes",
      snapshot.balances.minutes,
      snapshot.availability.voice ? "available" : "unavailable",
    ]);
    rows.push([
      "SkyBeak AI",
      snapshot.skybeak ? snapshot.skybeak.totalTokens : null,
      "tokens",
      snapshot.balances.tokens,
      snapshot.availability.skybeak ? "available" : "unavailable",
    ]);
    rows.push([
      "API Marketplace",
      snapshot.marketplace ? snapshot.marketplace.recordedRequests : null,
      "requests",
      snapshot.balances.prepaidCents,
      snapshot.availability.marketplace ? "available" : "unavailable",
    ]);
  } else if (snapshot.service === "voice" && snapshot.voice) {
    const v = snapshot.voice;
    rows.push(["Voice Summary", "Value", "Unit"]);
    rows.push(["Total real calls", v.totalCalls, "calls"]);
    rows.push(["Billed minutes", v.billedMinutes, "minutes"]);
    rows.push(["Average valid duration", v.averageDurationSeconds, "seconds"]);
    rows.push(["Estimated default-duration calls", v.estimatedDurationCalls, "calls"]);
    rows.push(["Booked calls", v.bookedCalls, "calls"]);
    rows.push(["Booking conversion", v.bookingConversion, "ratio"]);
    rows.push(["Transferred calls", v.transferredCalls, "calls"]);
    rows.push(["Independent appointments (non-cancelled)", v.appointmentsCount, "appointments"]);
    rows.push(["Archived deleted-agent minutes (period)", v.archivedMinutesInPeriod, "minutes"]);
    rows.push(["Inbound calls", v.inboundCalls, "calls"]);
    rows.push(["Outbound calls", v.outboundCalls, "calls"]);
    rows.push(["Unknown direction calls", v.unknownDirectionCalls, "calls"]);
    rows.push(["Inbound answer rate", v.answerRate, "ratio"]);
    rows.push(["Inbound missed rate", v.missedRate, "ratio"]);
    rows.push(["Transfer completion rate", v.transferCompletionRate, "ratio"]);
    rows.push([]);
    rows.push(["Date", "Calls", "Billed Minutes", "Booked", "Transferred", "Other", "Unknown"]);
    for (const d of v.daily) {
      rows.push([d.date, d.calls, d.billedMinutes, d.booked, d.transferred, d.other, d.unknown]);
    }
    rows.push([]);
    rows.push(["Agent", "Active", "Calls", "Billed Minutes", "Booked Calls", "Booking Conversion", "Avg Duration (s)"]);
    for (const a of v.byAgent) {
      rows.push([a.agentName, a.active, a.totalCalls, a.billedMinutes, a.bookedCalls, a.bookingConversion, a.averageDurationSeconds]);
    }
  } else if (snapshot.service === "skybeak" && snapshot.skybeak) {
    const s = snapshot.skybeak;
    rows.push(["SkyBeak Summary", "Value", "Unit"]);
    rows.push(["Recorded requests", s.recordedRequests, "requests"]);
    rows.push(["Prompt tokens", s.inputTokens, "tokens"]);
    rows.push(["Completion tokens", s.outputTokens, "tokens"]);
    rows.push(["Total tokens", s.totalTokens, "tokens"]);
    rows.push(["Average end-to-end latency", s.averageLatencyMs, "ms"]);
    rows.push(["Failed requests", s.failedRequests, "requests"]);
    rows.push(["Success rate", s.successRate, "ratio"]);
    rows.push([]);
    rows.push(["Date", "Requests", "Input Tokens", "Output Tokens", "Total Tokens", "Avg Latency (ms)", "Failed Requests", "Success Rate"]);
    for (const d of s.daily) {
      rows.push([d.date, d.requests, d.inputTokens, d.outputTokens, d.totalTokens, d.averageLatencyMs, d.failedRequests, d.successRate]);
    }
    rows.push([]);
    rows.push(["Model", "Deleted", "Requests", "Input Tokens", "Output Tokens", "Total Tokens", "Avg Latency (ms)", "Failed Requests", "Success Rate"]);
    for (const m of s.byModel) {
      rows.push([m.modelName, m.isDeleted, m.requests, m.inputTokens, m.outputTokens, m.totalTokens, m.averageLatencyMs, m.failedRequests, m.successRate]);
    }
  } else if (snapshot.service === "marketplace" && snapshot.marketplace) {
    const m = snapshot.marketplace;
    rows.push(["Marketplace Summary", "Value", "Unit"]);
    rows.push(["Recorded requests", m.recordedRequests, "requests"]);
    rows.push(["HTTP 2xx successes", m.successfulRequests, "requests"]);
    rows.push(["HTTP 4xx client errors", m.clientErrorRequests, "requests"]);
    rows.push(["HTTP 5xx server errors", m.serverErrorRequests, "requests"]);
    rows.push(["Other HTTP statuses", m.otherStatusRequests, "requests"]);
    rows.push(["Upstream HTTP 429 responses", m.upstream429Requests, "requests"]);
    rows.push(["2xx share", m.successRate, "ratio"]);
    rows.push(["Average latency", m.averageLatencyMs, "ms"]);
    rows.push(["Settled credits consumed", m.consumedCents, "cents"]);
    rows.push(["Unattributed account-level credits", m.unattributedConsumedCents, "cents"]);
    rows.push(["Gateway rejections (local)", m.gatewayRejectionsTotal, "requests"]);
    rows.push([]);
    rows.push(["Date", "Requests", "2xx", "4xx", "5xx", "Other", "Avg Latency (ms)", "Settled Credits (cents)"]);
    for (const d of m.daily) {
      rows.push([d.date, d.requests, d.successfulRequests, d.clientErrorRequests, d.serverErrorRequests, d.otherStatusRequests, d.averageLatencyMs, d.consumedCents]);
    }
    rows.push([]);
    rows.push(["API Product", "Requests", "2xx Share", "Avg Latency (ms)", "Settled Credits (cents)"]);
    for (const p of m.byProduct) {
      rows.push([p.productName, p.requests, p.successRate, p.averageLatencyMs, p.consumedCents]);
    }
  }

  return padRows(rows);
}

export function downloadAnalyticsCsv(snapshot: AnalyticsSnapshot, filters: AnalyticsFilters): void {
  const csv = buildAnalyticsCsv(snapshot, filters);
  const filename = buildCsvFilename(snapshot.service, snapshot.period.start, snapshot.period.end);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
