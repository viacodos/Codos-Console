"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { ViaCodosLogo } from "./ViaCodosLogo";

interface EnterpriseLoadingScreenProps {
  title?: string;
  subtitle?: string;
  badge?: string;
}

export function EnterpriseLoadingScreen({
  title = "Preparing your workspace",
  subtitle = "Verifying your session and syncing services…",
  badge = "Encrypted session · Via Codos Cloud",
}: EnterpriseLoadingScreenProps) {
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

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`relative flex min-h-screen w-full items-center justify-center overflow-hidden px-4 py-10 antialiased transition-colors duration-300 ${
        isLightTheme
          ? "bg-[#F8FAFC] text-slate-900"
          : "bg-[#090E1A] text-[#F1F5F9]"
      }`}
    >
      {/* Top viewport indeterminate progress rail */}
      <div
        aria-hidden="true"
        className={`fixed inset-x-0 top-0 z-50 h-[2px] overflow-hidden ${
          isLightTheme ? "bg-slate-200/80" : "bg-white/[0.06]"
        }`}
      >
        <div
          className={`codos-progress-bar h-full w-2/5 rounded-full ${
            isLightTheme
              ? "bg-gradient-to-r from-transparent via-[#0F766E] to-transparent"
              : "bg-gradient-to-r from-transparent via-[#2DD4BF] to-transparent"
          }`}
        />
      </div>

      {/* Subtle architectural grid backdrop */}
      <div
        aria-hidden="true"
        className={`codos-loading-grid pointer-events-none absolute inset-0 ${
          isLightTheme ? "opacity-70" : "opacity-100"
        }`}
      />

      {/* Restrained ambient halo */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-0 left-1/2 h-[340px] w-[620px] -translate-x-1/2 rounded-full blur-3xl ${
          isLightTheme ? "bg-[#0F766E]/[0.07]" : "bg-[#14B8A6]/[0.09]"
        }`}
      />

      {/* Centered status panel */}
      <div
        className={`relative z-10 w-full max-w-[388px] rounded-2xl border p-7 shadow-2xl backdrop-blur-xl ${
          isLightTheme
            ? "border-slate-200/90 bg-white/95 shadow-slate-900/[0.06]"
            : "border-[#F1F5F9]/12 bg-[#111C2E]/90 shadow-black/50"
        }`}
      >
        <div className="flex flex-col items-center text-center">
          <div className="mb-6">
            <ViaCodosLogo size="sm" />
          </div>

          {/* Card progress bar */}
          <div
            aria-hidden="true"
            className={`mb-5 h-[3px] w-full max-w-[240px] overflow-hidden rounded-full ${
              isLightTheme ? "bg-slate-200" : "bg-white/[0.08]"
            }`}
          >
            <div
              className={`codos-progress-bar h-full w-2/5 rounded-full ${
                isLightTheme
                  ? "bg-gradient-to-r from-[#0F766E]/20 via-[#0F766E] to-[#0F766E]/20"
                  : "bg-gradient-to-r from-[#14B8A6]/20 via-[#2DD4BF] to-[#14B8A6]/20"
              }`}
            />
          </div>

          <h1
            className={`text-base font-semibold tracking-tight ${
              isLightTheme ? "text-slate-900" : "text-[#F1F5F9]"
            }`}
          >
            {title}
          </h1>
          <p
            className={`mt-1.5 text-xs leading-relaxed ${
              isLightTheme ? "text-slate-600" : "text-slate-400"
            }`}
          >
            {subtitle}
          </p>
        </div>

        <div
          className={`mt-6 flex items-center justify-center gap-2 border-t pt-4 text-[11px] font-medium ${
            isLightTheme
              ? "border-slate-200/80 text-slate-500"
              : "border-white/[0.08] text-slate-400"
          }`}
        >
          <ShieldCheck
            className={`h-3.5 w-3.5 shrink-0 ${
              isLightTheme ? "text-[#0F766E]" : "text-[#2DD4BF]"
            }`}
            aria-hidden="true"
          />
          <span>{badge}</span>
        </div>
      </div>
    </div>
  );
}
