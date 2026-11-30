"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CreditCard, ReceiptText } from "lucide-react";
import { useAuth, type Profile, type Service } from "@/context/AuthContext";

type UserRow = Profile & { services: Service[] };

export default function AdminBillingPage() {
  const { request } = useAuth();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    request("/admin/users").then(async response => {
      if (!response.ok) throw new Error("Could not load billing accounts");
      return response.json();
    }).then(result => { if (active) setUsers(result.users); })
      .catch(cause => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request]);

  const rows = useMemo(() => users.flatMap(user => user.services.map(service => ({ user, service }))), [users]);
  const active = rows.filter(row => row.service.status === "active");
  const pending = rows.filter(row => row.service.status === "pending_billing");

  return <div className="space-y-6"><header><p className="text-xs font-bold uppercase tracking-[0.22em] text-emerald-300">Accounts & plans</p><h1 className="mt-2 text-3xl font-bold">Payouts / Billing</h1><p className="mt-2 text-sm text-slate-400">Service plans and billing status across Via Codos accounts.</p></header>
    {error && <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</p>}
    {loading && <p className="text-sm text-slate-400">Loading billing accounts…</p>}
    {!loading && !error && <><div className="grid gap-4 sm:grid-cols-3"><div className="rounded-2xl border border-emerald-300/15 bg-[#102332]/75 p-5"><CreditCard className="h-5 w-5 text-emerald-300" /><p className="mt-4 text-sm text-slate-400">Active service plans</p><p className="mt-1 text-3xl font-bold">{active.length}</p></div><div className="rounded-2xl border border-amber-300/15 bg-[#102332]/75 p-5"><ReceiptText className="h-5 w-5 text-amber-300" /><p className="mt-4 text-sm text-slate-400">Pending billing</p><p className="mt-1 text-3xl font-bold">{pending.length}</p></div><div className="rounded-2xl border border-emerald-300/15 bg-[#102332]/75 p-5"><p className="text-sm text-slate-400">Payout ledger</p><p className="mt-4 text-lg font-semibold">Not connected</p><p className="mt-1 text-xs text-slate-400">No payout transactions are available from the current API.</p></div></div><section className="overflow-hidden rounded-2xl border border-emerald-300/15 bg-[#102332]/75"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-5"><div><h2 className="font-bold">Plans awaiting billing</h2><p className="mt-1 text-xs text-slate-400">Selected plans are saved now. Billing via Polar.sh will be enabled at launch.</p></div><Link href="/admin/users" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-300">Manage users<ArrowRight className="h-4 w-4" /></Link></div>{pending.length ? <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="bg-white/[0.04] text-xs text-slate-400"><tr>{["User", "Service", "Plan", "Status"].map(label => <th key={label} className="px-5 py-3">{label}</th>)}</tr></thead><tbody className="divide-y divide-white/5">{pending.map(({ user, service }) => <tr key={`${user.id}-${service.service_type}`}><td className="px-5 py-4"><span className="block font-medium">{user.full_name}</span><span className="text-xs text-slate-400">{user.email}</span></td><td className="px-5 py-4">{service.service_type === "skybeak" ? "SkyBeak AI Models" : "Call Colleague"}</td><td className="px-5 py-4 capitalize">{service.plan}</td><td className="px-5 py-4 text-amber-200">Pending Billing</td></tr>)}</tbody></table></div> : <p className="p-5 text-sm text-slate-400">No plans are awaiting billing.</p>}</section></>}
  </div>;
}
