import type { CallLogItem } from "./types";

export function dailyCalls(calls: CallLogItem[], days: number, now = new Date()) {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const buckets = Array.from({length: days}, (_, i) => ({
    day: new Date(end - (days - i - 1) * 86400000).toISOString().slice(0, 10),
    count: 0,
  }));
  const dates = new Map(buckets.map(bucket => [bucket.day, bucket]));
  for (const call of calls) {
    const bucket = dates.get(call.createdAt?.slice(0, 10) ?? "");
    if (bucket) bucket.count++;
  }
  return buckets;
}
