import { expect, test } from "vitest";
import { timezoneOptionGroups, timezoneOptions, localPreview } from "./timezones";

test("lists browser zones and includes saved aliases without duplicates", () => {
  const options = timezoneOptions("US/Eastern", new Date("2026-01-01T23:45Z"));
  const values = new Set(options.map((o) => o.value));
  expect(values.size).toBe(options.length);
  for (const zone of [...Intl.supportedValuesOf("timeZone"), "UTC", "US/Eastern"]) {
    expect(values.has(zone)).toBe(true);
  }
  expect(options.find((o) => o.value === "Asia/Colombo")?.label).toContain("UTC+05:30");
  expect(localPreview("Asia/Colombo", new Date("2026-01-01T23:45Z"))).toContain("Jan 2");
});

test("offsets follow daylight saving transitions", () => {
  const ny = (date: string) =>
    timezoneOptions("America/New_York", new Date(date)).find(
      (o) => o.value === "America/New_York"
    )?.label;
  expect(ny("2026-03-08T06:59Z")).toContain("UTC-05:00");
  expect(ny("2026-03-08T07:00Z")).toContain("UTC-04:00");
});

test("groups all zones by region without duplicates and pins detected & selected", () => {
  const groups = timezoneOptionGroups(
    "Europe/London",
    new Date("2026-01-15T12:00Z"),
    "Asia/Colombo"
  );
  expect(groups[0].label).toBe("Detected & Selected");
  expect(groups[0].options.map((o) => o.value)).toEqual([
    "Asia/Colombo",
    "Europe/London",
  ]);
  const allValues = groups.flatMap((g) => g.options.map((o) => o.value));
  expect(new Set(allValues).size).toBe(allValues.length);
  for (const zone of [...Intl.supportedValuesOf("timeZone"), "UTC"]) {
    expect(allValues).toContain(zone);
  }
});

test("attaches searchable country, abbreviation, and offset keywords", () => {
  const options = timezoneOptions("Asia/Colombo", new Date("2026-01-15T12:00Z"));
  const colombo = options.find((o) => o.value === "Asia/Colombo")!;
  const india = options.find(
    (o) => o.value === "Asia/Kolkata" || o.value === "Asia/Calcutta"
  )!;
  const ny = options.find((o) => o.value === "America/New_York")!;
  const london = options.find((o) => o.value === "Europe/London")!;

  expect(colombo.keywords.toLowerCase()).toContain("sri lanka");
  expect(colombo.keywords).toContain("+05:30");
  expect(india.keywords.toLowerCase()).toContain("india");
  expect(india.keywords).toContain("IST");
  expect(ny.keywords).toContain("EST");
  expect(london.keywords.toLowerCase()).toContain("united kingdom");
});
