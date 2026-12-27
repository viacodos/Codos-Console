import { describe, expect, it } from "vitest";
import {
  formatDurationSeconds,
  formatLatencyMs,
  formatPercentRatio,
  formatUsdCents,
} from "./formatters";

describe("analytics formatters", () => {
  it("formats ratios, durations, latency, and USD cents", () => {
    expect(formatUsdCents(2450)).toBe("$24.50");
    expect(formatUsdCents(0)).toBe("$0.00");
    expect(formatUsdCents(null)).toBe("Not configured");
    expect(formatPercentRatio(0.336)).toBe("33.6%");
    expect(formatPercentRatio(null)).toBe("—");
    expect(formatDurationSeconds(94)).toBe("1m 34s");
    expect(formatLatencyMs(820)).toBe("820 ms");
  });
});
