"use client";

import { useEffect, useState } from "react";
import { Activity, CheckCircle2, Clock3 } from "lucide-react";
import type { ApiUsageRecord, MarketplaceApi } from "./types";

import { useAuth } from "@/context/AuthContext";
import { MarketplaceSelect } from "./MarketplaceSelect";

type UsageFilter = "All" | "Success" | "Errors";

interface Usage {
  requests: number;
  successes: number;
  averageLatency: number | null;
  daily: Array<{ date: string; requests: number }>;
  records: Omit<ApiUsageRecord, "tokensOrUnits">[];
}

const CHART_BAR_HEIGHTS = [24, 42, 30, 62, 48, 76, 54, 68, 38, 84, 58, 72, 46, 64];

function ApiUsageSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-4">
      <span className="sr-only">Loading gateway usage…</span>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3" aria-hidden="true">
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="glass-panel rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="codos-skel h-3 w-24" />
              <span className="codos-skel h-4 w-4 rounded" />
            </div>
            <span className="codos-skel h-6 w-20" />
          </div>
        ))}
      </div>
      <section className="glass-panel rounded-2xl p-5 space-y-4" aria-hidden="true">
        <div className="flex items-center justify-between gap-2">
          <span className="codos-skel h-4 w-36" />
          <span className="codos-skel h-3 w-28" />
        </div>
        <div className="h-36 flex items-end gap-2 border-b border-[#F1F5F9]/10">
          {CHART_BAR_HEIGHTS.map((height, idx) => (
            <span
              key={idx}
              className="codos-skel flex-1 rounded-t-md rounded-b-none"
              style={{ height: `${height}%` }}
            />
          ))}
        </div>
        <div className="flex justify-between">
          <span className="codos-skel h-2.5 w-16" />
          <span className="codos-skel h-2.5 w-12" />
        </div>
      </section>
      <section className="glass-panel rounded-2xl p-5 space-y-3" aria-hidden="true">
        <div className="flex items-center justify-between gap-3">
          <span className="codos-skel h-4 w-32" />
          <span className="codos-skel h-8 w-24 rounded-lg" />
        </div>
        <div className="space-y-2.5 pt-1">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="grid grid-cols-4 gap-3 py-2 border-b border-[#F1F5F9]/5"
            >
              <span className="codos-skel h-3.5 w-28 max-w-full" />
              <span className="codos-skel h-3.5 w-36 max-w-full" />
              <span className="codos-skel h-3.5 w-12" />
              <span className="codos-skel h-3.5 w-14" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function ApiUsageAnalytics({ api }: { api: MarketplaceApi }) {
  const { user, loading } = useAuth();
  if (loading) return <ApiUsageSkeleton />;
  if (!user) return <p>Sign in to see your gateway usage.</p>;
  return <AccountUsage key={user.id + ":" + api.slug} slug={api.slug} />;
}

function AccountUsage({ slug }: { slug: string }) {
  const { request } = useAuth();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState<UsageFilter>("All");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await request(`/usage/marketplace/${encodeURIComponent(slug)}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const result: Usage = await response.json();
        if (!controller.signal.aborted) { setUsage(result); setError(false); }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [request, slug]);
  if (error) return <p role="alert">Could not load gateway usage.</p>;
  if (!usage) return <ApiUsageSkeleton />;
  const successful = (code: number) => code >= 200 && code < 300;
  const filtered = usage.records.filter(row => filter === "All" || successful(row.statusCode) === (filter === "Success"));
  const max = Math.max(1, ...usage.daily.map(day => day.requests));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <Kpi icon={Activity} label="Total Requests" value={usage.requests.toLocaleString()} />
        <Kpi icon={CheckCircle2} label="Success Rate" value={usage.requests ? `${Math.round(usage.successes / usage.requests * 100)}%` : "N/A"} />
        <Kpi icon={Clock3} label="Avg Latency" value={usage.averageLatency === null ? "N/A" : `${usage.averageLatency} ms`} />
      </div>
      <section className="glass-panel rounded-2xl p-5">
        <div className="flex justify-between items-center"><h2 className="text-sm font-bold">Daily request volume</h2><span className="text-[10px] text-[#CBD5E1]">Last 14 days · UTC</span></div>
        <div className="mt-5 h-36 flex items-end gap-2 border-b border-[#F1F5F9]/10">
          {usage.daily.map(day => <div key={day.date} title={`${day.date}: ${day.requests} requests`} className="flex-1 self-end bg-teal-400" style={{ height: `${day.requests / max * 100}%` }} />)}
        </div>
        <div className="mt-2 flex justify-between text-[9px] text-[#CBD5E1]/70"><span>13 days ago</span><span>Today</span></div>
      </section>
      <section className="glass-panel rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold">Recent request log</h2>
          <MarketplaceSelect
            ariaLabel="Filter requests by status"
            size="sm"
            value={filter}
            onChange={(val) => setFilter(val as UsageFilter)}
            options={[
              { value: "All", label: "All" },
              { value: "Success", label: "Success" },
              { value: "Errors", label: "Errors" },
            ]}
            className="min-w-[100px]"
          />
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-[10px]">
            <thead><tr className="text-[#CBD5E1]/70 border-b border-[#F1F5F9]/10"><th className="py-2 pr-3">Timestamp</th><th className="py-2 pr-3">Method + Path</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Latency</th></tr></thead>
            <tbody>{filtered.map((row) => <tr key={row.id} className="border-b border-[#F1F5F9]/5"><td className="py-2.5 pr-3 text-[#CBD5E1]">{new Date(row.timestamp).toLocaleString()}</td><td className="py-2.5 pr-3"><b className="mr-2">{row.method}</b><code>{row.endpoint}</code></td><td className={`py-2.5 pr-3 ${successful(row.statusCode) ? "text-emerald-300" : "text-amber-300"}`}>{row.statusCode}</td><td className="py-2.5 pr-3">{row.latencyMs} ms</td></tr>)}</tbody>
          </table>
          {filtered.length === 0 && (
            <p className="py-6 text-center text-xs text-[#CBD5E1]">
              {usage.requests === 0
                ? "No gateway requests recorded for this API in the last 14 days."
                : "No requests match this filter."}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function Kpi({ icon: Icon, label, value }: { icon: typeof Activity; label: string; value: string }) {
  return <div className="glass-panel rounded-xl p-4"><div className="flex justify-between"><span className="text-[10px] text-[#CBD5E1]">{label}</span><Icon className="w-4 h-4 text-[#14B8A6]" /></div><p className="mt-3 text-lg font-bold">{value}</p></div>;
}
