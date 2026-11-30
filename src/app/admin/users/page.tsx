"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth, type Profile, type Service } from "@/context/AuthContext";

type UserRow = Profile & { services: Service[] };

export default function AdminUsersPage() {
  const { request, user: currentUser } = useAuth();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");
  const [service, setService] = useState("all");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    const selected = new URLSearchParams(window.location.search).get("service");
    if (selected === "skybeak" || selected === "call_colleague") setService(selected);
  }, []);
  useEffect(() => { let active = true; request("/admin/users").then(async response => { if (!response.ok) throw new Error("Could not load users"); return response.json(); }).then(data => { if (active) setUsers(data.users); }).catch(cause => { if (active) setError(cause.message); }); return () => { active = false; }; }, [request]);
  const filtered = useMemo(() => users.filter(user => `${user.full_name} ${user.email} ${user.country}`.toLowerCase().includes(query.toLowerCase()) && (role === "all" || user.role === role) && (status === "all" || user.account_status === status) && (service === "all" || user.services.some(item => item.service_type === service && item.status === "active"))), [users, query, role, status, service]);
  async function update(user: UserRow, changes: Partial<Pick<UserRow, "role" | "account_status">>) {
    setBusy(user.id); setError("");
    try {
      const response = await request(`/admin/users/${user.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Could not update user");
      setUsers(previous => previous.map(item => item.id === user.id ? result : item));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update user"); }
    finally { setBusy(null); }
  }
  return <div className="space-y-5"><div><h1 className="text-2xl font-bold">User management</h1><p className="text-sm text-slate-400">Manage account access and see onboarded services.</p></div><div className="flex flex-wrap gap-2"><input value={query} onChange={event => setQuery(event.target.value)} aria-label="Search users" placeholder="Search name, email, country" className="min-w-56 flex-1 rounded-lg border border-slate-600 bg-[#111C2E] px-3 py-2" /><select aria-label="Filter role" value={role} onChange={event => setRole(event.target.value)} className="rounded-lg border border-slate-600 bg-[#111C2E] px-3 py-2"><option value="all">All roles</option><option value="user">Users</option><option value="admin">Admins</option></select><select aria-label="Filter status" value={status} onChange={event => setStatus(event.target.value)} className="rounded-lg border border-slate-600 bg-[#111C2E] px-3 py-2"><option value="all">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option></select><select aria-label="Filter onboarded service" value={service} onChange={event => setService(event.target.value)} className="rounded-lg border border-slate-600 bg-[#111C2E] px-3 py-2"><option value="all">All services</option><option value="call_colleague">Call Colleague</option><option value="skybeak">SkyBeak</option></select></div>{error && <p role="alert" className="text-rose-300">{error}</p>}<div className="overflow-x-auto rounded-xl border border-slate-700"><table className="min-w-full text-left text-sm"><thead className="bg-slate-800 text-slate-300"><tr>{["Name / Email", "Country", "WhatsApp / Telegram", "Role", "Status", "Onboarded services", "Actions"].map(label => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-700 bg-[#111C2E]">{filtered.map(user => <tr key={user.id}><td className="px-4 py-3"><span className="block font-semibold">{user.full_name}</span><span className="text-slate-400">{user.email}</span></td><td className="px-4 py-3">{user.country || "—"}</td><td className="px-4 py-3">{user.contact_number || "—"}</td><td className="px-4 py-3 capitalize">{user.role}</td><td className="px-4 py-3 capitalize">{user.account_status}</td><td className="px-4 py-3">{user.services.length ? user.services.map(service => <span key={service.service_type} className="mr-1 inline-block rounded-full bg-teal-400/10 px-2 py-1 text-xs text-teal-200">{service.service_type === "skybeak" ? "SkyBeak" : "Call Colleague"} · {service.status.replaceAll("_", " ")}</span>) : "None"}</td><td className="space-x-2 whitespace-nowrap px-4 py-3"><button disabled={busy === user.id || user.id === currentUser?.id} onClick={() => update(user, { role: user.role === "admin" ? "user" : "admin" })} className="rounded border border-teal-400/40 px-2 py-1 text-xs disabled:opacity-40">{user.role === "admin" ? "Make user" : "Make admin"}</button><button disabled={busy === user.id || user.id === currentUser?.id} onClick={() => update(user, { account_status: user.account_status === "active" ? "suspended" : "active" })} className="rounded border border-slate-500 px-2 py-1 text-xs disabled:opacity-40">{user.account_status === "active" ? "Suspend" : "Activate"}</button></td></tr>)}</tbody></table>{filtered.length === 0 && <p className="p-5 text-sm text-slate-400">No users match these filters.</p>}</div></div>;
}
