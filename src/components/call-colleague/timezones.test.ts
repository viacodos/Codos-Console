import { expect, test } from "vitest";
import { timezoneOptions, localPreview } from "./timezones";

test("lists browser zones and includes saved aliases without duplicates", () => {
  const options = timezoneOptions("US/Eastern", new Date("2026-01-01T23:45Z"));
  const values = new Set(options.map(o => o.value));
  expect(values.size).toBe(options.length);
  for (const zone of [...Intl.supportedValuesOf("timeZone"), "UTC", "US/Eastern"]) expect(values.has(zone)).toBe(true);
  expect(options.find(o => o.value==="Asia/Colombo")?.label).toContain("UTC+05:30");
  expect(localPreview("Asia/Colombo",new Date("2026-01-01T23:45Z"))).toContain("Jan 2");
});

test("offsets follow daylight saving transitions", () => {
  const ny = (date:string) => timezoneOptions("America/New_York",new Date(date))
    .find(o=>o.value==="America/New_York")?.label;
  expect(ny("2026-03-08T06:59Z")).toContain("UTC-05:00");
  expect(ny("2026-03-08T07:00Z")).toContain("UTC-04:00");
});
