"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ViaCodosLogo } from "./ViaCodosLogo";
import { GoogleSignInButton } from "./auth/GoogleSignInButton";
import { EnterpriseLoadingScreen } from "./EnterpriseLoadingScreen";

function useIsLightTheme(): boolean {
  const [isLightTheme, setIsLightTheme] = useState(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.getAttribute("data-theme") === "light"
  );

  useEffect(() => {
    const checkTheme = () => {
      setIsLightTheme(
        document.documentElement.getAttribute("data-theme") === "light"
      );
    };
    const observer = new MutationObserver(checkTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  return isLightTheme;
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const {
    user,
    token,
    loading,
    sessionExpired,
    sessionExpiredEmail,
    authRecoveryRequired,
  } = useAuth();
  const isLightTheme = useIsLightTheme();

  if (loading) {
    return (
      <EnterpriseLoadingScreen
        title="Verifying your session"
        subtitle="Securing access to your Via Codos workspace…"
      />
    );
  }

  if (user && token && !sessionExpired && !authRecoveryRequired) {
    return <>{children}</>;
  }

  const formKey = `${sessionExpired ? "expired" : "fresh"}:${
    sessionExpiredEmail ?? ""
  }`;
  return (
    <AuthGateScreen
      key={formKey}
      isLightTheme={isLightTheme}
      sessionExpired={sessionExpired}
      initialEmail={sessionExpired ? sessionExpiredEmail ?? "" : ""}
    />
  );
}

function AuthGateScreen({
  isLightTheme,
  sessionExpired,
  initialEmail,
}: {
  isLightTheme: boolean;
  sessionExpired: boolean;
  initialEmail: string;
}) {
  const { login, register, googleSignIn } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleGoogleCredential = async (credential: string) => {
    setError("");
    setBusy(true);
    try {
      await googleSignIn(credential);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Google sign-in failed."
      );
    } finally {
      setBusy(false);
    }
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const data = new FormData(event.currentTarget);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
      } else {
        await register({
          full_name: String(data.get("full_name")),
          email: email.trim(),
          password,
          country: String(data.get("country")),
          contact_number: String(data.get("contact_number")),
        });
      }
      setPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  const inputClass = isLightTheme
    ? "mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all focus:border-[#14213D] focus:ring-2 focus:ring-[#14213D]/15"
    : "mt-1.5 w-full rounded-xl border border-slate-700/80 bg-[#0B1222] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition-all focus:border-[#14B8A6] focus:ring-2 focus:ring-[#14B8A6]/20";

  const labelClass = isLightTheme
    ? "block text-xs font-semibold text-slate-700"
    : "block text-xs font-semibold text-slate-300";

  return (
    <div
      className={`flex min-h-screen flex-col antialiased transition-colors duration-300 ${
        isLightTheme
          ? "bg-[#F8FAFC] text-slate-900"
          : "bg-[#0F172A] text-slate-100"
      }`}
    >
      <header
        className={`flex h-16 items-center justify-between border-b px-4 sm:px-6 ${
          isLightTheme
            ? "border-slate-200 bg-white"
            : "border-[#F1F5F9]/12 bg-[#090E1A]/95"
        }`}
      >
        <Link href="/" aria-label="Via Codos home">
          <ViaCodosLogo size="sm" />
        </Link>
        <Link
          href="/"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
            isLightTheme
              ? "border-slate-200 text-slate-700 hover:border-[#0F766E]/50 hover:text-[#0F766E]"
              : "border-[#F1F5F9]/15 text-slate-200 hover:border-[#14B8A6]/50 hover:text-[#2DD4BF]"
          }`}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to home
        </Link>
      </header>

      <main className="grid flex-1 place-items-center px-4 py-10">
        <div
          className={`w-full max-w-[440px] space-y-5 rounded-2xl border p-7 shadow-xl ${
            isLightTheme
              ? "border-slate-200 bg-white shadow-slate-900/5"
              : "border-[#F1F5F9]/12 bg-[#111C2E] shadow-black/35"
          }`}
        >
          {sessionExpired && (
            <div
              role="status"
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-xs leading-relaxed ${
                isLightTheme
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-amber-400/35 bg-amber-500/10 text-amber-200"
              }`}
            >
              <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Your session has expired.</p>
                <p className="mt-0.5 opacity-90">
                  Please sign in again to continue right where you left off.
                </p>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className={`h-5 w-5 ${
                  isLightTheme ? "text-[#0F766E]" : "text-[#2DD4BF]"
                }`}
                aria-hidden="true"
              />
              <h1 className="text-2xl font-bold tracking-tight">
                {mode === "register"
                  ? "Create your Codos account"
                  : sessionExpired
                    ? "Sign in to continue"
                    : "Sign in to Codos"}
              </h1>
            </div>
            <p
              className={`text-sm ${
                isLightTheme ? "text-slate-600" : "text-slate-400"
              }`}
            >
              Access Call Colleague, SkyBeak AI, and API Marketplace from one
              workspace.
            </p>
          </div>

          <GoogleSignInButton
            isLightTheme={isLightTheme}
            disabled={busy}
            onCredential={handleGoogleCredential}
            onError={setError}
          />

          <div
            className={`flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider ${
              isLightTheme ? "text-slate-400" : "text-slate-500"
            }`}
          >
            <span
              className={`h-px flex-1 ${
                isLightTheme ? "bg-slate-200" : "bg-white/10"
              }`}
            />
            <span>
              or {mode === "register" ? "sign up" : "sign in"} with email
            </span>
            <span
              className={`h-px flex-1 ${
                isLightTheme ? "bg-slate-200" : "bg-white/10"
              }`}
            />
          </div>

          <form onSubmit={submit} className="space-y-4">
            {mode === "register" && (
              <>
                <label className={labelClass}>
                  Full name
                  <input
                    name="full_name"
                    required
                    disabled={busy}
                    placeholder="Your full name"
                    autoComplete="name"
                    className={inputClass}
                  />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className={labelClass}>
                    Country
                    <input
                      name="country"
                      required
                      disabled={busy}
                      placeholder="Sri Lanka"
                      autoComplete="country-name"
                      className={inputClass}
                    />
                  </label>
                  <label className={labelClass}>
                    WhatsApp / Telegram
                    <input
                      name="contact_number"
                      type="tel"
                      required
                      disabled={busy}
                      placeholder="+94 77 123 4567"
                      autoComplete="tel"
                      className={inputClass}
                    />
                  </label>
                </div>
              </>
            )}

            <label className={labelClass}>
              Email
              <input
                name="email"
                type="email"
                required
                disabled={busy}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="username"
                className={inputClass}
              />
            </label>

            <label className={labelClass}>
              <span>Password</span>
              <div className="relative mt-1.5">
                <input
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  disabled={busy}
                  minLength={mode === "register" ? 10 : undefined}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={
                    mode === "register"
                      ? "At least 10 characters"
                      : "Your password"
                  }
                  autoComplete={
                    mode === "register" ? "new-password" : "current-password"
                  }
                  autoFocus={Boolean(sessionExpired && email && mode === "login")}
                  className={`${inputClass} mt-0 pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className={`absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1.5 transition-colors ${
                    isLightTheme
                      ? "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                      : "text-slate-400 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </label>

            {error && (
              <div
                role="alert"
                className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                  isLightTheme
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : "border-rose-500/35 bg-rose-500/10 text-rose-200"
                }`}
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#14B8A6] px-4 text-sm font-bold text-[#071622] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {busy && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>
                {busy
                  ? mode === "login"
                    ? "Signing in…"
                    : "Creating account…"
                  : mode === "login"
                    ? "Sign in"
                    : "Create account"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setError("");
              }}
              className={`w-full cursor-pointer text-xs font-semibold transition-colors ${
                isLightTheme
                  ? "text-[#0F766E] hover:text-[#115E59]"
                  : "text-[#2DD4BF] hover:text-[#5EEAD4]"
              }`}
            >
              {mode === "login"
                ? "Need an account? Register"
                : "Already have an account? Sign in"}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
