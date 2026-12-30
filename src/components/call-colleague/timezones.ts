import fallback from "./timezoneFallback.json";

// The fallback is the location column of IANA zone.tab for older browsers.
export function browserTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export interface TimezoneOption {
  value: string;
  label: string;
  keywords: string;
  offsetMinutes: number;
}

export interface TimezoneGroup {
  label: string;
  options: TimezoneOption[];
}

const TIMEZONE_ALIASES: Record<string, string> = {
  UTC: "Coordinated Universal Time GMT Z Universal",
  "Asia/Colombo": "Sri Lanka SLST Kandy Galle Jaffna",
  "Asia/Kolkata": "India IST Mumbai Delhi New Delhi Bangalore Bengaluru Chennai Hyderabad Pune",
  "Asia/Calcutta": "India IST Kolkata Mumbai Delhi Bangalore",
  "America/New_York": "United States USA US Eastern EST EDT Boston Miami Atlanta Philadelphia",
  "America/Chicago": "United States USA US Central CST CDT Dallas Houston Austin Minneapolis",
  "America/Denver": "United States USA US Mountain MST MDT Salt Lake City",
  "America/Phoenix": "United States USA US Arizona Mountain MST",
  "America/Los_Angeles": "United States USA US Pacific PST PDT San Francisco Seattle San Diego Las Vegas",
  "America/Anchorage": "United States USA US Alaska AKST AKDT",
  "Pacific/Honolulu": "United States USA US Hawaii HST",
  "America/Toronto": "Canada Eastern EST EDT Ottawa Montreal",
  "America/Vancouver": "Canada Pacific PST PDT Victoria",
  "America/Edmonton": "Canada Mountain MST MDT Calgary",
  "America/Winnipeg": "Canada Central CST CDT",
  "America/Halifax": "Canada Atlantic AST ADT",
  "America/Mexico_City": "Mexico CST CDT",
  "America/Sao_Paulo": "Brazil BRT BRST Rio de Janeiro",
  "America/Argentina/Buenos_Aires": "Argentina ART",
  "America/Bogota": "Colombia COT",
  "America/Lima": "Peru PET",
  "America/Santiago": "Chile CLT CLST",
  "Europe/London": "United Kingdom UK Britain England Scotland Wales GMT BST Manchester",
  "Europe/Dublin": "Ireland IST GMT",
  "Europe/Paris": "France CET CEST Lyon Marseille",
  "Europe/Berlin": "Germany CET CEST Munich Frankfurt Hamburg",
  "Europe/Madrid": "Spain CET CEST Barcelona",
  "Europe/Rome": "Italy CET CEST Milan",
  "Europe/Amsterdam": "Netherlands Holland CET CEST",
  "Europe/Brussels": "Belgium CET CEST",
  "Europe/Zurich": "Switzerland CET CEST Geneva",
  "Europe/Vienna": "Austria CET CEST",
  "Europe/Stockholm": "Sweden CET CEST",
  "Europe/Oslo": "Norway CET CEST",
  "Europe/Copenhagen": "Denmark CET CEST",
  "Europe/Helsinki": "Finland EET EEST",
  "Europe/Athens": "Greece EET EEST",
  "Europe/Warsaw": "Poland CET CEST",
  "Europe/Prague": "Czech Republic Czechia CET CEST",
  "Europe/Lisbon": "Portugal WET WEST",
  "Europe/Istanbul": "Turkey TRT",
  "Europe/Moscow": "Russia MSK",
  "Asia/Dubai": "United Arab Emirates UAE Gulf GST Abu Dhabi Sharjah",
  "Asia/Qatar": "Qatar Doha AST",
  "Asia/Riyadh": "Saudi Arabia AST Jeddah",
  "Asia/Kuwait": "Kuwait AST",
  "Asia/Bahrain": "Bahrain AST",
  "Asia/Muscat": "Oman GST",
  "Asia/Karachi": "Pakistan PKT Lahore Islamabad",
  "Asia/Dhaka": "Bangladesh BST",
  "Asia/Kathmandu": "Nepal NPT",
  "Asia/Bangkok": "Thailand ICT",
  "Asia/Ho_Chi_Minh": "Vietnam ICT Hanoi Saigon",
  "Asia/Singapore": "Singapore SGT",
  "Asia/Kuala_Lumpur": "Malaysia MYT",
  "Asia/Jakarta": "Indonesia WIB",
  "Asia/Manila": "Philippines PHT",
  "Asia/Shanghai": "China CST Beijing Shenzhen Guangzhou",
  "Asia/Hong_Kong": "Hong Kong HKT",
  "Asia/Taipei": "Taiwan CST",
  "Asia/Tokyo": "Japan JST Osaka",
  "Asia/Seoul": "South Korea Korea KST",
  "Asia/Jerusalem": "Israel IST IDT Tel Aviv",
  "Australia/Sydney": "Australia AEST AEDT Melbourne Canberra",
  "Australia/Melbourne": "Australia AEST AEDT",
  "Australia/Brisbane": "Australia AEST Gold Coast",
  "Australia/Perth": "Australia AWST",
  "Australia/Adelaide": "Australia ACST ACDT",
  "Pacific/Auckland": "New Zealand NZST NZDT Wellington",
  "Africa/Johannesburg": "South Africa SAST Cape Town",
  "Africa/Cairo": "Egypt EET EEST",
  "Africa/Lagos": "Nigeria WAT",
  "Africa/Nairobi": "Kenya EAT",
  "Africa/Casablanca": "Morocco WET",
};

const REGION_ORDER = [
  "Americas",
  "Europe",
  "Asia",
  "Africa",
  "Australia & Pacific",
  "Atlantic & Indian",
  "UTC & Other",
] as const;

const formatters = new Map<string, Intl.DateTimeFormat>();
const nameFormatters = new Map<string, { long: Intl.DateTimeFormat; short: Intl.DateTimeFormat }>();

function offset(zone: string, at: Date) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    formatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(at).map((p) => [p.type, Number(p.value)]));
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return wall / 60000 - Math.floor(at.getTime() / 60000);
}

function zoneNames(zone: string, at: Date): string {
  let pair = nameFormatters.get(zone);
  if (!pair) {
    pair = {
      long: new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "long" }),
      short: new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }),
    };
    nameFormatters.set(zone, pair);
  }
  const longName = pair.long.formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
  const shortName = pair.short.formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
  return `${longName} ${shortName}`.trim();
}

function regionOf(zone: string): (typeof REGION_ORDER)[number] {
  if (zone === "UTC" || zone.startsWith("Etc/")) return "UTC & Other";
  const prefix = zone.split("/")[0];
  if (prefix === "America" || prefix === "US" || prefix === "Canada") return "Americas";
  if (prefix === "Europe") return "Europe";
  if (prefix === "Asia") return "Asia";
  if (prefix === "Africa") return "Africa";
  if (prefix === "Australia" || prefix === "Pacific") return "Australia & Pacific";
  if (prefix === "Atlantic" || prefix === "Indian") return "Atlantic & Indian";
  return "UTC & Other";
}

function buildOption(value: string, at: Date): TimezoneOption | null {
  try {
    const minutes = offset(value, at);
    const absolute = Math.abs(minutes);
    const sign = minutes < 0 ? "-" : "+";
    const hNum = Math.floor(absolute / 60);
    const hours = String(hNum).padStart(2, "0");
    const fraction = String(absolute % 60).padStart(2, "0");
    const offsetStr = `UTC${sign}${hours}:${fraction}`;
    const label = `${value.replaceAll("_", " ")} (${offsetStr})`;
    const names = zoneNames(value, at);
    const aliases = TIMEZONE_ALIASES[value] ?? "";
    const offsetAliases = `${sign}${hours}:${fraction} ${sign}${hNum}:${fraction} GMT${sign}${hNum}:${fraction} GMT${sign}${hours}:${fraction}`;
    const keywords = [names, aliases, offsetAliases, value.replaceAll("/", " ").replaceAll("_", " ")]
      .filter(Boolean)
      .join(" ");
    return { value, label, keywords, offsetMinutes: minutes };
  } catch {
    // Browsers with older timezone data may reject newer location names.
    return null;
  }
}

export function timezoneOptions(selected: string, at: Date): TimezoneOption[] {
  const zones = new Set(["UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? fallback)]);
  if (selected) zones.add(selected);
  const options: TimezoneOption[] = [];
  for (const value of zones) {
    const built = buildOption(value, at);
    if (built) options.push(built);
  }
  options.sort((a, b) => a.offsetMinutes - b.offsetMinutes || a.label.localeCompare(b.label));
  return options;
}

export function timezoneOptionGroups(
  selected: string,
  at: Date,
  detected: string = browserTimezone()
): TimezoneGroup[] {
  const all = timezoneOptions(selected, at);
  const byValue = new Map(all.map((opt) => [opt.value, opt]));

  const pinnedValues: string[] = [];
  if (detected && byValue.has(detected)) pinnedValues.push(detected);
  if (selected && byValue.has(selected) && !pinnedValues.includes(selected)) {
    pinnedValues.push(selected);
  }
  const pinnedSet = new Set(pinnedValues);

  const groups: TimezoneGroup[] = [];
  if (pinnedValues.length > 0) {
    groups.push({
      label: "Detected & Selected",
      options: pinnedValues.map((val) => byValue.get(val)!),
    });
  }

  const buckets = new Map<string, TimezoneOption[]>();
  for (const region of REGION_ORDER) buckets.set(region, []);
  for (const opt of all) {
    if (pinnedSet.has(opt.value)) continue;
    buckets.get(regionOf(opt.value))!.push(opt);
  }
  for (const region of REGION_ORDER) {
    const options = buckets.get(region)!;
    if (options.length > 0) {
      groups.push({ label: region, options });
    }
  }
  return groups;
}

export function localPreview(zone: string, at: Date) {
  try {
    return "Local time: " + new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(at);
  } catch {
    return "Choose a valid timezone to preview local time.";
  }
}
