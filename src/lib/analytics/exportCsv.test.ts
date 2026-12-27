import { describe, expect, it } from "vitest";
import { buildAnalyticsCsv, buildCsvFilename, sanitizeCsvCell } from "./exportCsv";
import type { AnalyticsFilters, AnalyticsSnapshot } from "@/types/analytics";

describe("analytics CSV export", () => {
  it("neutralizes spreadsheet formulas including leading whitespace/control chars", () => {
    expect(sanitizeCsvCell("=SUM(A1:A2)")).toBe(`"'=SUM(A1:A2)"`);
    expect(sanitizeCsvCell("   +cmd|' /C calc'!A0")).toBe(`"'   +cmd|' /C calc'!A0"`);
    expect(sanitizeCsvCell("\t-100")).toBe(`"'\t-100"`);
    expect(sanitizeCsvCell("\x01@evil")).toBe(`"'\x01@evil"`);
  });

  it("keeps legitimate numbers numeric and escapes quotes/newlines", () => {
    expect(sanitizeCsvCell(42)).toBe("42");
    expect(sanitizeCsvCell(0)).toBe("0");
    expect(sanitizeCsvCell(null)).toBe("");
    expect(sanitizeCsvCell(`Alpha, "Beta"\nLine2`)).toBe(`"Alpha, ""Beta""\nLine2"`);
  });

  it("formats filenames per service", () => {
    expect(buildCsvFilename("overview", "2026-12-01", "2026-12-22")).toBe(
      "codos-overview-2026-12-01-2026-12-22.csv"
    );
    expect(buildCsvFilename("voice", "2026-12-01", "2026-12-22")).toBe(
      "codos-call-colleague-2026-12-01-2026-12-22.csv"
    );
    expect(buildCsvFilename("skybeak", "2026-12-01", "2026-12-22")).toBe(
      "codos-skybeak-2026-12-01-2026-12-22.csv"
    );
    expect(buildCsvFilename("marketplace", "2026-12-01", "2026-12-22")).toBe(
      "codos-marketplace-2026-12-01-2026-12-22.csv"
    );
  });

  it("produces consistent column counts and leaves unavailable values blank", () => {
    const snapshot: AnalyticsSnapshot = {
      period: { start: "2026-12-01", end: "2026-12-02", timezone: "Asia/Colombo" },
      service: "overview",
      generatedAt: "2026-12-02T10:00:00Z",
      balancesSnapshotAt: "2026-12-02T10:00:00Z",
      balances: {
        minutes: 750,
        minutesAllocation: 900,
        minutesUsedInCycle: 150,
        minutesPlanLimit: 900,
        minutesRechargeRemaining: 0,
        minutesCycleStart: "2026-12-01T00:00:00Z",
        tokens: null,
        tokensAllocation: null,
        tokensAsOf: null,
        prepaidCents: 2450,
      },
      availability: { voice: true, skybeak: true, marketplace: true, marketplaceLedger: false },
      voice: {
        available: true,
        totalCalls: 1,
        billedMinutes: 2,
        averageDurationSeconds: 90,
        estimatedDurationCalls: 0,
        bookedCalls: 1,
        bookingConversion: 1,
        transferredCalls: 0,
        otherOutcomeCalls: 0,
        unknownOutcomeCalls: 0,
        appointmentsCount: 1,
        appointmentsNote: "independent",
        simulatedExcludedCount: 0,
        archivedMinutesInPeriod: 0,
        archivedMinutesTotal: 0,
        archivedNote: null,
        timestampBasis: "recorded",
        outcomes: { booked: 1, transferred: 0, other: 0, unknown: 0 },
        daily: [],
        hourlyActivity: [],
        byAgent: [],
        agents: [],
        inboundCalls: null,
        outboundCalls: null,
        unknownDirectionCalls: null,
        confirmedAnsweredInboundCalls: null,
        confirmedMissedInboundCalls: null,
        unknownInboundOutcomeCalls: null,
        answerRate: null,
        missedRate: null,
        transferAttemptedCalls: null,
        transferCompletedCalls: null,
        transferCompletionRate: null,
        directionCoverage: null,
      },
      skybeak: null,
      marketplace: null,
      dailyUsage: [
        { date: "2026-12-01", voiceMinutes: 2, aiTokens: 0, apiRequests: 0, marketplaceCents: null },
        { date: "2026-12-02", voiceMinutes: 0, aiTokens: 0, apiRequests: 0, marketplaceCents: null },
      ],
      alerts: [],
      coverage: { voiceDirection: false, skybeakFailures: false, gatewayRejections: false },
    };
    const filters: AnalyticsFilters = {
      service: "overview",
      preset: "custom",
      start: "2026-12-01",
      end: "2026-12-02",
      timezone: "Asia/Colombo",
      agentId: "",
      modelId: "",
      productId: "",
      channel: "all",
    };

    const csv = buildAnalyticsCsv(snapshot, filters);
    const lines = csv.split("\r\n");
    const colCounts = new Set(lines.map((line) => line.split(",").length));
    expect(colCounts.size).toBe(1);
    expect(csv).toContain("Asia/Colombo");
    expect(csv).toContain("voiceDirection=awaiting_tracking");
    expect(csv).toContain("2026-12-01,2,0,0,");
  });
});
