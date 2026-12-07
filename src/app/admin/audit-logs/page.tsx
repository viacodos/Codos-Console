"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, Search } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

type ActivityItem = { service_type: string; user_id: string; status: string; created_at: string };

export default function AdminAuditLogsPage() {
  const { request } = useAuth();
  const [events, setEvents] = useState<ActivityItem[]>([]);
  const [query, setQuery] = useState("");
  const [service, setService] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    request("/admin/overview").then(async response => {
      if (!response.ok) throw new Error("Could not load recent activity");
      return response.json();
    }).then(result => { if (active) setEvents(result.recent_activity); })
      .catch(cause => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request]);

  const visible = useMemo(() => events.filter(item => (service === "all" || item.service_type === service) && `${item.user_id} ${item.service_type} ${item.status}`.toLowerCase().includes(query.toLowerCase())), [events, service, query]);

  return <div className="space-y-6"><header><p className="text-xs font-bold uppercase tracking-[0.22em] text-emerald-300">Account activity</p><h1 className="mt-2 text-3xl font-bold">Audit Logs</h1><p className="mt-2 text-sm text-slate-400">Recent Via Codos service onboarding activity.</p></header><div className="rounded-2xl border border-emerald-300/15 bg-[#102332]/75 p-4 text-sm text-slate-300"><Activity className="mr-2 inline h-4 w-4 text-emerald-300" />The current API supplies recent onboarding events. Role changes and payment events are not yet included in this log.</div>{error && <p role="alert" className="text-rose-300">{error}</p>}<div className="flex flex-wrap gap-3"><div className="relative min-w-56 flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" /><input aria-label="Search activity" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search user ID, service, status" className="w-full rounded-xl border border-slate-600 bg-[#102332] py-2 pl-9 pr-3 text-sm" /></div><select aria-label="Filter activity by service" value={service} onChange={event => setService(event.target.value)} className="rounded-xl border border-slate-600 bg-[#102332] px-3 py-2 text-sm"><option value="all">All services</option><option value="call_colleague">Call Colleague</option><option value="skybeak">SkyBeak</option></select></div><section className="overflow-hidden rounded-2xl border border-emerald-300/15 bg-[#102332]/75">{loading ? <p className="p-5 text-sm text-slate-400">Loading activity…</p> : visible.length ? <div className="divide-y divide-white/5">{visible.map((item, index) => <div key={`${item.user_id}-${item.service_type}-${index}`} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"><div><p className="font-semibold">{item.service_type === "skybeak" ? "SkyBeak AI Models" : "Call Colleague"}</p><p className="mt-1 font-mono text-xs text-slate-400">User {item.user_id}</p></div><div className="text-right"><p className="capitalize text-emerald-300">{item.status.replaceAll("_", " ")}</p><time className="mt-1 block text-xs text-slate-400">{new Date(item.created_at).toLocaleString()}</time></div></div>)}</div> : <p className="p-5 text-sm text-slate-400">No activity matches these filters.</p>}</section></div>;
}
