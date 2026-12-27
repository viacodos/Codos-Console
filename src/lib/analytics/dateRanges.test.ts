import { describe, expect, it } from "vitest";
import {
  MAX_ANALYTICS_RANGE_DAYS,
  calendarDaysInclusive,
  resolvePresetRange,
  validateDateRange,
} from "./dateRanges";

describe("analytics dateRanges", () => {
  const fixedNow = new Date("2026-12-22T18:30:00Z"); // 2026-12-23 in Asia/Colombo, 2026-12-22 in UTC

  it("computes rolling ranges inclusive of local today across timezones", () => {
    expect(resolvePresetRange("today", "UTC", fixedNow)).toEqual({
      start: "2026-12-22",
      end: "2026-12-22",
    });
    expect(resolvePresetRange("today", "Asia/Colombo", fixedNow)).toEqual({
      start: "2026-12-23",
      end: "2026-12-23",
    });
    expect(resolvePresetRange("last_7_days", "UTC", fixedNow)).toEqual({
      start: "2026-12-16",
      end: "2026-12-22",
    });
    expect(resolvePresetRange("last_30_days", "UTC", fixedNow)).toEqual({
      start: "2026-11-23",
      end: "2026-12-22",
    });
  });

  it("computes this_month ending today and previous_month across year boundary", () => {
    expect(resolvePresetRange("this_month", "UTC", fixedNow)).toEqual({
      start: "2026-12-01",
      end: "2026-12-22",
    });
    expect(resolvePresetRange("previous_month", "UTC", new Date("2026-01-15T12:00:00Z"))).toEqual({
      start: "2025-12-01",
      end: "2025-12-31",
    });
  });

  it("rejects future, reversed, and oversized ranges", () => {
    expect(validateDateRange("2026-12-20", "2026-12-23", "UTC", fixedNow)).toMatch(/Future/i);
    expect(validateDateRange("2026-12-22", "2026-12-20", "UTC", fixedNow)).toMatch(/before/i);
    expect(calendarDaysInclusive("2025-12-22", "2026-12-22")).toBe(366);
    expect(validateDateRange("2025-12-22", "2026-12-22", "UTC", fixedNow)).toBeNull();
    expect(validateDateRange("2025-12-21", "2026-12-22", "UTC", fixedNow)).toMatch(
      new RegExp(String(MAX_ANALYTICS_RANGE_DAYS))
    );
  });
});
