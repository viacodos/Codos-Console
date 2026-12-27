import fallback from "./timezoneFallback.json";

// The fallback is the location column of IANA zone.tab for older browsers.
export function browserTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function offset(zone: string, at: Date) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      year: "numeric", month: "numeric", day: "numeric",
    });
    formatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(at).map(p => [p.type, Number(p.value)]));
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return wall / 60000 - Math.floor(at.getTime() / 60000);
}

export function timezoneOptions(selected: string, at: Date) {
  const zones = new Set(["UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? fallback)]);
  if (selected) zones.add(selected);
  const options = [];
  for (const value of zones) {
    try {
      const minutes = offset(value, at);
      const absolute = Math.abs(minutes);
      const hours = String(Math.floor(absolute / 60)).padStart(2, "0");
      const fraction = String(absolute % 60).padStart(2, "0");
      const label = value.replaceAll("_", " ") + " (UTC" + (minutes < 0 ? "-" : "+") + hours + ":" + fraction + ")";
      options.push({value, label});
    } catch {
      // Browsers with older timezone data may reject newer location names.
    }
  }
  return options;
}

export function localPreview(zone: string, at: Date) {
  try {
    return "Local time: " + new Intl.DateTimeFormat("en-US", {
      timeZone: zone, weekday: "short", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit", timeZoneName: "short",
    }).format(at);
  } catch {
    return "Choose a valid timezone to preview local time.";
  }
}
