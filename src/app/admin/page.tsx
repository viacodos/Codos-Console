"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowRight, BarChart3, BrainCircuit, ChevronDown, PhoneCall, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

type RecentActivity = { service_type: string; user_id: string; status: string; created_at: string };
type Overview = {
  total_users: number;
  active_users: { skybeak: number; call_colleague: number };
  skybeak: { status: string; available_models: string[]; active_users: number; token_throughput?: number | null; sla_status?: string };
  call_colleague: { status: string; voice_latency_ms: number | null; sla_status: string; active_users: number };
  recent_activity: RecentActivity[];
};

const glass = "rounded-3xl border border-emerald-300/15 bg-[#102332]/75 shadow-[0_24px_70px_rgba(0,0,0,0.24)] backdrop-blur-xl";

function StatusPill({ label, ready }: { label: string; ready: boolean }) {
  return <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${ready ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200" : "border-amber-400/25 bg-amber-400/10 text-amber-200"}`}><span className={`h-1.5 w-1.5 rounded-full ${ready ? "bg-emerald-400 shadow-[0_0_10px_#34d399]" : "bg-amber-400"}`} />{label}</span>;
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-2xl border border-white/5 bg-white/[0.035] p-3"><p className="text-xs text-slate-400">{label}</p><p className="mt-1 text-lg font-bold text-slate-100">{value}</p></div>;
}

export default function AdminPage() {
  const { request } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState<"call_colleague" | "skybeak" | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await request("/admin/overview");
      if (!response.ok) throw new Error("Could not load the admin overview");
      setData(await response.json() as Overview);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the admin overview");
    } finally {
      setRefreshing(false);
    }
  }, [request]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  return <div className="space-y-6">
    <section className={`${glass} relative overflow-hidden p-6 sm:p-8`}>
      <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-emerald-400/15 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 left-1/3 h-32 w-72 rounded-full bg-cyan-400/10 blur-3xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-5"><div><p className="text-xs font-bold uppercase tracking-[0.25em] text-emerald-300">Via Codos Cloud</p><h1 className="mt-2 text-3xl font-bold sm:text-4xl">Admin overview</h1><p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-300">Monitor Call Colleague, SkyBeak AI Models, and the people using them from one workspace.</p></div><button onClick={() => void load()} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-2 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />Refresh status</button></div>
      <div className="relative mt-6 flex flex-wrap gap-2 text-xs text-slate-400"><span className="inline-flex items-center gap-2"><Activity className="h-3.5 w-3.5 text-emerald-300" />Updates every 30 seconds</span><span>·</span><span>Metrics reflect the latest backend snapshot</span></div>
    </section>

    {error && <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</p>}
    {!data && !error && <p className="text-sm text-slate-400">Loading service status…</p>}
    {data && <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Link href="/admin/users" className={`${glass} group p-5 transition hover:border-emerald-400/40`}><div className="flex justify-between"><Users className="h-5 w-5 text-emerald-300" /><ArrowRight className="h-4 w-4 text-slate-500 transition group-hover:translate-x-1 group-hover:text-emerald-300" /></div><p className="mt-4 text-sm text-slate-400">Registered users</p><p className="mt-1 text-3xl font-bold">{data.total_users}</p><p className="mt-2 text-xs text-emerald-300">Manage users</p></Link>
        <Link href="/admin/users?service=call_colleague" className={`${glass} group p-5 transition hover:border-emerald-400/40`}><div className="flex justify-between"><PhoneCall className="h-5 w-5 text-emerald-300" /><ArrowRight className="h-4 w-4 text-slate-500 transition group-hover:translate-x-1 group-hover:text-emerald-300" /></div><p className="mt-4 text-sm text-slate-400">Call Colleague active users</p><p className="mt-1 text-3xl font-bold">{data.active_users.call_colleague}</p><p className="mt-2 text-xs text-emerald-300">Filter onboarded users</p></Link>
        <Link href="/admin/users?service=skybeak" className={`${glass} group p-5 transition hover:border-emerald-400/40`}><div className="flex justify-between"><BrainCircuit className="h-5 w-5 text-emerald-300" /><ArrowRight className="h-4 w-4 text-slate-500 transition group-hover:translate-x-1 group-hover:text-emerald-300" /></div><p className="mt-4 text-sm text-slate-400">SkyBeak active users</p><p className="mt-1 text-3xl font-bold">{data.active_users.skybeak}</p><p className="mt-2 text-xs text-emerald-300">Filter onboarded users</p></Link>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <article className={`${glass} relative overflow-hidden p-5 sm:p-6`}><div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-emerald-400/10 blur-3xl" /><div className="relative flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-400/15 text-emerald-300"><PhoneCall className="h-5 w-5" /></span><div><h2 className="text-lg font-bold">Call Colleague</h2><p className="text-xs text-slate-400">Voice service health</p></div></div><StatusPill label={data.call_colleague.status === "configured" ? "Configured" : "Needs setup"} ready={data.call_colleague.status === "configured"} /></div><div className="relative mt-6 grid grid-cols-3 gap-2"><Metric label="Active users" value={data.call_colleague.active_users} /><Metric label="Voice latency" value={data.call_colleague.voice_latency_ms === null ? "No data" : `${data.call_colleague.voice_latency_ms} ms`} /><Metric label="SLA status" value={data.call_colleague.sla_status === "unknown" ? "Not measured" : data.call_colleague.sla_status} /></div><div className="relative mt-5 flex flex-wrap gap-3"><button aria-expanded={expanded === "call_colleague"} onClick={() => setExpanded(expanded === "call_colleague" ? null : "call_colleague")} className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 px-4 py-2 text-sm font-semibold text-emerald-200 hover:bg-emerald-400/10">Inspect service<ChevronDown className={`h-4 w-4 transition ${expanded === "call_colleague" ? "rotate-180" : ""}`} /></button><Link href="/admin/users?service=call_colleague" className="inline-flex items-center gap-2 px-2 py-2 text-sm text-slate-300 hover:text-emerald-200">View users<ArrowRight className="h-4 w-4" /></Link></div>{expanded === "call_colleague" && <div className="relative mt-5 rounded-2xl border border-emerald-400/15 bg-emerald-400/5 p-4 text-sm text-slate-300"><p>Configuration: <strong className="text-slate-100">{data.call_colleague.status.replaceAll("_", " ")}</strong></p><p className="mt-2">Voice latency and SLA appear when telemetry is available from the service.</p></div>}</article>
        <article className={`${glass} relative overflow-hidden p-5 sm:p-6`}><div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-cyan-400/10 blur-3xl" /><div className="relative flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-400/15 text-cyan-300"><BrainCircuit className="h-5 w-5" /></span><div><h2 className="text-lg font-bold">SkyBeak AI Models</h2><p className="text-xs text-slate-400">Model availability</p></div></div><StatusPill label={data.skybeak.status === "available" ? "Available" : "Unavailable"} ready={data.skybeak.status === "available"} /></div><div className="relative mt-6 grid grid-cols-3 gap-2"><Metric label="Active models" value={data.skybeak.available_models.length} /><Metric label="Token throughput" value={data.skybeak.token_throughput == null ? "No data" : `${data.skybeak.token_throughput}/min`} /><Metric label="SLA status" value={data.skybeak.sla_status || "Not measured"} /></div><div className="relative mt-5 flex flex-wrap gap-3"><button aria-expanded={expanded === "skybeak"} onClick={() => setExpanded(expanded === "skybeak" ? null : "skybeak")} className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 px-4 py-2 text-sm font-semibold text-emerald-200 hover:bg-emerald-400/10">Inspect models<ChevronDown className={`h-4 w-4 transition ${expanded === "skybeak" ? "rotate-180" : ""}`} /></button><Link href="/admin/users?service=skybeak" className="inline-flex items-center gap-2 px-2 py-2 text-sm text-slate-300 hover:text-emerald-200">View users<ArrowRight className="h-4 w-4" /></Link></div>{expanded === "skybeak" && <div className="relative mt-5 rounded-2xl border border-cyan-400/15 bg-cyan-400/5 p-4 text-sm text-slate-300"><p className="font-semibold text-slate-100">Available models</p><p className="mt-2">{data.skybeak.available_models.join(", ") || "No active models in the catalog."}</p><p className="mt-2">{data.skybeak.active_users} users currently onboarded.</p></div>}</article>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]"><section className={`${glass} p-5 sm:p-6`}><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs uppercase tracking-[0.2em] text-emerald-300">Onboarding</p><h2 className="mt-1 text-lg font-bold">Recent service activity</h2></div><Link href="/admin/audit-logs" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-300 hover:text-emerald-200">Inspect activity<ArrowRight className="h-4 w-4" /></Link></div><div className="mt-4 divide-y divide-white/5">{data.recent_activity.length ? data.recent_activity.slice(0, 5).map((item, index) => <div key={`${item.user_id}-${item.service_type}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><span><span className="mr-2 inline-block h-2 w-2 rounded-full bg-emerald-400" />{item.service_type === "skybeak" ? "SkyBeak" : "Call Colleague"}<span className="ml-2 text-slate-500">{item.user_id.slice(0, 8)}</span></span><span className="text-xs text-slate-400">{item.status.replaceAll("_", " ")} · {new Date(item.created_at).toLocaleString()}</span></div>) : <p className="py-4 text-sm text-slate-400">No onboarding activity yet.</p>}</div></section><section className={`${glass} p-5 sm:p-6`}><ShieldCheck className="h-6 w-6 text-emerald-300" /><h2 className="mt-4 text-lg font-bold">Quick actions</h2><p className="mt-2 text-sm text-slate-400">Review accounts, service plans, and recent activity.</p><div className="mt-5 grid gap-2"><Link href="/admin/users" className="flex items-center justify-between rounded-xl border border-white/10 p-3 text-sm hover:border-emerald-400/40"><span className="flex items-center gap-2"><Users className="h-4 w-4 text-emerald-300" />Manage users</span><ArrowRight className="h-4 w-4" /></Link><Link href="/admin/workspace" className="flex items-center justify-between rounded-xl border border-white/10 p-3 text-sm hover:border-emerald-400/40"><span className="flex items-center gap-2"><BarChart3 className="h-4 w-4 text-emerald-300" />Admin workspace</span><ArrowRight className="h-4 w-4" /></Link><Link href="/admin/audit-logs" className="flex items-center justify-between rounded-xl border border-white/10 p-3 text-sm hover:border-emerald-400/40"><span className="flex items-center gap-2"><Activity className="h-4 w-4 text-emerald-300" />Audit activity</span><ArrowRight className="h-4 w-4" /></Link></div></section></div>
    </>}
  </div>;
}
