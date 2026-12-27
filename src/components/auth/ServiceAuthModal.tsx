"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

type GoogleIdentity = {
  accounts: { id: {
    initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void;
    renderButton: (element: HTMLElement, options: { theme: string; size: string; text: string; width: number }) => void;
  } };
};

declare global { interface Window { google?: GoogleIdentity } }

type Props = { initialMode?: "create" | "sign-in"; open: boolean; serviceName?: string; onClose: () => void; onSuccess?: () => void | Promise<void> };
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";

export default function ServiceAuthModal(props: Props) {
  return props.open ? <ServiceAuthDialog {...props} /> : null;
}

function ServiceAuthDialog({ open, initialMode, serviceName, onClose, onSuccess }: Props) {
  const { login, register, googleSignIn } = useAuth();
  const [mode, setMode] = useState<"create" | "sign-in">(initialMode ?? "create");
  const [form, setForm] = useState({ full_name: "", email: "", password: "", country: "", contact_number: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [googleReady, setGoogleReady] = useState(false);
  const googleButton = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (!open || !GOOGLE_CLIENT_ID || !googleReady || !window.google || !googleButton.current) return;
    const target = googleButton.current;
    target.replaceChildren();
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: async ({ credential }) => {
        setError(""); setBusy(true);
        try { await googleSignIn(credential); await onSuccess?.(); onClose(); }
        catch (cause) { setError(cause instanceof Error ? cause.message : "Google sign-in failed."); }
        finally { setBusy(false); }
      },
    });
    window.google.accounts.id.renderButton(target, { theme: "outline", size: "large", text: "continue_with", width: Math.min(320, target.clientWidth) });
  }, [open, googleReady, googleSignIn, onSuccess, onClose]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      if (mode === "create") await register(form);
      else await login(form.email, form.password);
      await onSuccess?.();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in. Please try again.");
    } finally { setBusy(false); }
  };

  const field = (name: keyof typeof form, label: string, type = "text", placeholder = "") => (
    <label className="block text-xs font-medium text-[#CBD5E1]" key={name}>
      {label}
      <input required value={form[name]} onChange={event => setForm(current => ({ ...current, [name]: event.target.value }))}
        type={type} autoComplete={mode === "create" ? name === "password" ? "new-password" : "off" : name === "password" ? "current-password" : "username"}
        minLength={name === "password" && mode === "create" ? 10 : undefined}
        placeholder={placeholder} className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#0B1423] px-3 py-2.5 text-sm text-white outline-none focus:border-[#14B8A6]" />
    </label>
  );

  const googleOption = GOOGLE_CLIENT_ID
    ? <div className="flex min-h-11 justify-center" ref={googleButton} aria-label="Continue with Google">{!googleReady && <span className="text-xs text-[#CBD5E1]">Loading Google sign-in…</span>}</div>
    : <button type="button" onClick={() => setError("Google sign-in needs NEXT_PUBLIC_GOOGLE_CLIENT_ID and GOOGLE_CLIENT_ID. Use email sign-in for local testing.")} className="w-full rounded-xl border border-white/20 px-4 py-2.5 text-sm font-semibold hover:border-[#14B8A6]">Continue with Google</button>;

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="service-auth-title"
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-[#14B8A6]/25 bg-[#111D30] p-0 text-white shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm">
      {GOOGLE_CLIENT_ID && <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" onReady={() => setGoogleReady(true)} />}
      <div className="px-4 pb-4 sm:px-6 sm:pb-6">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 bg-[#111D30] pt-4 pb-2 sm:pt-6 [@media(max-height:450px)]:static">
          <div><h2 id="service-auth-title" className="text-xl font-bold">Continue to {serviceName || "your plan"}</h2><p className="mt-1 text-sm text-[#CBD5E1]">One Codos account works across Call Colleague and SkyBeak.</p></div>
          <button type="button" onClick={onClose} aria-label="Close sign in" className="rounded-lg p-1.5 hover:bg-white/10"><X className="h-5 w-5" /></button>
        </div>
        <div className="mt-2 grid grid-cols-2 rounded-xl border border-white/10 p-1" role="tablist" aria-label="Account access">
          {([ ["create", "Create Account"], ["sign-in", "Sign In"] ] as const).map(([value, label]) =>
            <button type="button" role="tab" aria-selected={mode === value} key={value} onClick={() => { setMode(value); setError(""); }} className={`rounded-lg px-3 py-2 text-sm font-semibold ${mode === value ? "bg-[#14B8A6] text-[#0F172A]" : "text-[#CBD5E1]"}`}>{label}</button>)}
        </div>
        <div className="mt-5">{googleOption}</div>
        <div className="my-4 flex items-center gap-3 text-xs text-[#CBD5E1]"><span className="h-px flex-1 bg-white/15" />or {mode === "create" ? "sign up" : "sign in"} with email<span className="h-px flex-1 bg-white/15" /></div>
        <form onSubmit={submit} autoComplete={mode === "create" ? "off" : "on"} className="space-y-3">
          {mode === "create" && field("full_name", "Full Name", "text", "Your full name")}
          {field("email", "Email", "email", "you@example.com")}
          {field("password", "Password", "password", mode === "create" ? "At least 10 characters" : "Your password")}
          {mode === "create" && <>{field("country", "Country", "text", "Your country")}{field("contact_number", "WhatsApp / Telegram Number", "tel", "+94 77 123 4567")}</>}
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <button disabled={busy} type="submit" className="w-full rounded-xl bg-[#14B8A6] px-4 py-3 text-sm font-bold text-[#0F172A] disabled:opacity-60">{busy ? "Please wait…" : mode === "create" ? "Create Account & Continue" : "Sign In & Continue"}</button>
        </form>
      </div>
    </dialog>
  );
}
