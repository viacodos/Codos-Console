"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  Mail,
  Phone,
  User,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ViaCodosLogo } from "@/components/ViaCodosLogo";
import { GoogleSignInButton } from "./GoogleSignInButton";

type Props = {
  initialMode?: "create" | "sign-in";
  open: boolean;
  serviceName?: string;
  onClose: () => void;
  onSuccess?: () => void | Promise<void>;
};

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

export default function ServiceAuthModal(props: Props) {
  return props.open ? <ServiceAuthDialog {...props} /> : null;
}

function ServiceAuthDialog({
  initialMode,
  serviceName,
  onClose,
  onSuccess,
}: Props) {
  const { login, register, googleSignIn } = useAuth();
  const isLightTheme = useIsLightTheme();
  const [mode, setMode] = useState<"create" | "sign-in">(
    initialMode ?? "create"
  );
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    password: "",
    country: "",
    contact_number: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  const handleGoogleCredential = async (credential: string) => {
    setError("");
    setBusy(true);
    try {
      await googleSignIn(credential);
      await onSuccess?.();
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Google sign-in failed."
      );
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "create") {
        await register({
          ...form,
          full_name: form.full_name.trim(),
          email: form.email.trim(),
          country: form.country.trim(),
          contact_number: form.contact_number.trim(),
        });
      } else {
        await login(form.email.trim(), form.password);
      }
      await onSuccess?.();
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not sign in. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const labelClass = isLightTheme
    ? "block text-xs font-semibold text-slate-700"
    : "block text-xs font-semibold text-slate-300";

  const iconClass = isLightTheme
    ? "pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
    : "pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500";

  const inputBaseClass = isLightTheme
    ? "h-10 w-full rounded-xl border border-slate-300 bg-white py-2 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all focus:border-[#14213D] focus:ring-2 focus:ring-[#14213D]/15"
    : "h-10 w-full rounded-xl border border-slate-700/80 bg-[#0B1222] py-2 pl-10 pr-3.5 text-sm text-[#F1F5F9] placeholder:text-slate-500 outline-none transition-all focus:border-[#14B8A6] focus:ring-2 focus:ring-[#14B8A6]/20";

  const renderField = (
    name: keyof typeof form,
    label: string,
    Icon: typeof User,
    options?: {
      type?: string;
      placeholder?: string;
      autoComplete?: string;
      minLength?: number;
      passwordToggle?: boolean;
    }
  ) => {
    const isPasswordField = Boolean(options?.passwordToggle);
    const inputType = isPasswordField
      ? showPassword
        ? "text"
        : "password"
      : options?.type || "text";

    return (
      <label className={labelClass} key={name}>
        <span>{label}</span>
        <div className="relative mt-1">
          <Icon className={iconClass} aria-hidden="true" />
          <input
            required
            disabled={busy}
            value={form[name]}
            onChange={(event) =>
              setForm((current) => ({ ...current, [name]: event.target.value }))
            }
            type={inputType}
            autoComplete={options?.autoComplete}
            minLength={options?.minLength}
            placeholder={options?.placeholder}
            className={`${inputBaseClass} ${isPasswordField ? "pr-11" : ""}`}
          />
          {isPasswordField && (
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
          )}
        </div>
      </label>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
      aria-labelledby="service-auth-title"
      className={`fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[460px] overflow-hidden rounded-2xl border p-0 shadow-2xl transition-colors backdrop:bg-slate-950/75 backdrop:backdrop-blur-md ${
        isLightTheme
          ? "border-slate-200 bg-white text-slate-900 shadow-slate-900/20"
          : "border-[#F1F5F9]/15 bg-[#111C2E] text-[#F1F5F9] shadow-black/55"
      }`}
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <div
          className={`shrink-0 border-b px-5 pt-4 pb-3 sm:px-6 ${
            isLightTheme
              ? "border-slate-200/80 bg-white"
              : "border-[#F1F5F9]/10 bg-[#111C2E]"
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <ViaCodosLogo size="sm" />
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="Close sign in"
              className={`cursor-pointer rounded-lg p-1.5 transition-colors disabled:opacity-50 ${
                isLightTheme
                  ? "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  : "text-slate-400 hover:bg-white/10 hover:text-white"
              }`}
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-2.5 space-y-0.5">
            <h2 id="service-auth-title" className="text-lg font-bold tracking-tight">
              Continue to {serviceName || "your workspace"}
            </h2>
            <p
              className={`text-xs ${
                isLightTheme ? "text-slate-600" : "text-slate-400"
              }`}
            >
              One account for Call Colleague, SkyBeak AI &amp; API Marketplace.
            </p>
          </div>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-5 pt-3.5 pb-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-6">
          <div
            role="tablist"
            aria-label="Account access"
            className={`grid grid-cols-2 gap-1 rounded-xl border p-1 ${
              isLightTheme
                ? "border-slate-200 bg-slate-100"
                : "border-white/10 bg-[#0B1222]"
            }`}
          >
            {(
              [
                ["create", "Create Account"],
                ["sign-in", "Sign In"],
              ] as const
            ).map(([value, label]) => {
              const active = mode === value;
              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  key={value}
                  disabled={busy}
                  onClick={() => {
                    setMode(value);
                    setError("");
                  }}
                  className={`flex cursor-pointer items-center justify-center rounded-lg px-3 py-1.5 text-center text-xs font-bold transition-all disabled:cursor-not-allowed ${
                    active
                      ? "bg-[#14B8A6] text-[#071622] shadow-sm"
                      : isLightTheme
                        ? "text-slate-600 hover:text-slate-900"
                        : "text-slate-400 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <GoogleSignInButton
            isLightTheme={isLightTheme}
            compact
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
              or {mode === "create" ? "sign up" : "sign in"} with email
            </span>
            <span
              className={`h-px flex-1 ${
                isLightTheme ? "bg-slate-200" : "bg-white/10"
              }`}
            />
          </div>

          <form
            onSubmit={submit}
            autoComplete={mode === "create" ? "off" : "on"}
            className="space-y-2.5"
          >
            {mode === "create" &&
              renderField("full_name", "Full Name", User, {
                placeholder: "Your full name",
                autoComplete: "name",
              })}

            {renderField("email", "Email", Mail, {
              type: "email",
              placeholder: "you@example.com",
              autoComplete: "username",
            })}

            {renderField("password", "Password", Lock, {
              placeholder:
                mode === "create" ? "At least 10 characters" : "Your password",
              autoComplete:
                mode === "create" ? "new-password" : "current-password",
              minLength: mode === "create" ? 10 : undefined,
              passwordToggle: true,
            })}

            {mode === "create" && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {renderField("country", "Country", Globe, {
                  placeholder: "Sri Lanka",
                  autoComplete: "country-name",
                })}
                {renderField("contact_number", "WhatsApp / Telegram", Phone, {
                  type: "tel",
                  placeholder: "+94 77 123 4567",
                  autoComplete: "tel",
                })}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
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
              disabled={busy}
              type="submit"
              className="mt-1 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#14B8A6] px-4 text-sm font-bold text-[#071622] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>
                {busy
                  ? mode === "create"
                    ? "Creating account…"
                    : "Signing in…"
                  : mode === "create"
                    ? "Create Account & Continue"
                    : "Sign In & Continue"}
              </span>
            </button>
          </form>
        </div>
      </div>
    </dialog>
  );
}
