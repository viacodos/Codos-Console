"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "@/context/AuthContext";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, loading, login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (loading) return <div className="grid min-h-screen place-items-center bg-[#0F172A] text-slate-300">Loading workspace…</div>;
  if (user) return <>{children}</>;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setBusy(true);
    const data = new FormData(event.currentTarget);
    try {
      if (mode === "login") await login(String(data.get("email")), String(data.get("password")));
      else await register({ full_name: String(data.get("full_name")), email: String(data.get("email")), password: String(data.get("password")), country: String(data.get("country")), contact_number: String(data.get("contact_number")) });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not sign in"); }
    finally { setBusy(false); }
  }
  return <main className="grid min-h-screen place-items-center bg-[#0F172A] px-4 text-slate-100"><form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-2xl border border-slate-700 bg-[#111C2E] p-7 shadow-xl"><h1 className="text-2xl font-bold">{mode === "login" ? "Sign in to Codos" : "Create your Codos account"}</h1><p className="text-sm text-slate-400">Access Call Colleague and SkyBeak from one workspace.</p>{mode === "register" && <><input name="full_name" required placeholder="Full name" className="w-full rounded-lg border border-slate-600 bg-slate-900 p-3" /><input name="country" required placeholder="Country" className="w-full rounded-lg border border-slate-600 bg-slate-900 p-3" /><input name="contact_number" required placeholder="WhatsApp / Telegram number" className="w-full rounded-lg border border-slate-600 bg-slate-900 p-3" /></>}<input name="email" type="email" required placeholder="Email" className="w-full rounded-lg border border-slate-600 bg-slate-900 p-3" /><input name="password" type="password" required minLength={mode === "register" ? 10 : undefined} placeholder="Password" className="w-full rounded-lg border border-slate-600 bg-slate-900 p-3" />{error && <p role="alert" className="text-sm text-rose-300">{error}</p>}<button disabled={busy} className="w-full rounded-lg bg-teal-400 p-3 font-bold text-slate-950 disabled:opacity-50">{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button><button type="button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }} className="w-full text-sm text-teal-300">{mode === "login" ? "Need an account? Register" : "Already have an account? Sign in"}</button></form></main>;
}
