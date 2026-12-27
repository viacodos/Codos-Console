import { describe, expect, it } from "vitest";
import { dailyCalls } from "./activity";
import type { CallLogItem } from "./types";

describe("Call activity", () => {
  const now = new Date("2026-01-02T00:20:00Z");
  it("keeps empty days and excludes records without dates", () => {
    const days = dailyCalls([{} as CallLogItem], 30, now);
    expect(days).toHaveLength(30);
    expect(days.every(d => !d.count)).toBe(true);
  });
  it("counts UTC dates across year boundaries", () => {
    const calls = ["2025-12-26","2025-12-27","2026-01-02","2026-01-02"].map(
      day => ({createdAt:day+"T00:10:00Z"} as CallLogItem)
    );
    expect(dailyCalls(calls,7,now).map(d => d.count)).toEqual([1,0,0,0,0,0,2]);
  });
});
