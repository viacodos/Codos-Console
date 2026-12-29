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

export default function ApiUsageAnalytics({ api }: { api: MarketplaceApi }) {
  const { user, loading } = useAuth();
  if (loading) return <p>Loading account...</p>;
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
  if (!usage) return <p>Loading gateway usage...</p>;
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
