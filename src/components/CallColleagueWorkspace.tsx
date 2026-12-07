"use client";

import React from "react";
import { ServiceSessionAction } from "@/components/auth/ServiceSessionAction";
import {
  PhoneCall,
  LayoutDashboard,
  Wand2,
  ShieldCheck,
} from "lucide-react";
import {
  CallColleagueProvider,
  useCallColleagueNavigation,
} from "./call-colleague/CallColleagueContext";
import { OnboardingStudio } from "./call-colleague/OnboardingStudio";
import { AdminPortal } from "./call-colleague/AdminPortal";

export type CallColleagueSubView = "all" | "simulator" | "training" | "api";

interface CallColleagueWorkspaceProps {
  isLightTheme?: boolean;
}

function CallColleagueInnerWorkspace() {
  const { activeView, navigateTo } = useCallColleagueNavigation();

  const isStudioActive =
    activeView === "onboarding" || activeView === "success";
  const isPortalActive =
    activeView === "dashboard" || activeView === "login";

  return (
    <div className="call-colleague-root space-y-6 animate-in fade-in duration-200">
      {/* Top Mode Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#0B1221]/90 border border-slate-800/90 shadow-lg">
        <div className="flex items-center gap-2.5">
          <div className="cc-solid-badge w-9 h-9 rounded-xl bg-[#14B8A6] flex items-center justify-center text-[#0F172A] shadow-md shadow-[#14B8A6]/25">
            <PhoneCall className="w-4 h-4 stroke-[2.2]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white">
                CallColleague<span className="text-[#14B8A6]">.ai</span>
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#14B8A6]/15 text-[#14B8A6] border border-[#14B8A6]/35">
                Next.js 16 Integrated
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              24/7 Autonomous AI Voice Receptionist Studio & Customer Portal
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ServiceSessionAction serviceName="Call Colleague" serviceType="call_colleague" />
          <button
            type="button"
            onClick={() => navigateTo("onboarding")}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${isStudioActive
              ? "bg-[#14B8A6] text-[#0F172A] shadow-md shadow-[#14B8A6]/25"
              : "bg-slate-950/80 text-slate-300 hover:text-white border border-slate-800"
              }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Agent Setup Studio (6-Step Wizard)</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo("dashboard")}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${isPortalActive
              ? "bg-[#14B8A6] text-[#0F172A] shadow-md shadow-[#14B8A6]/25"
              : "bg-slate-950/80 text-slate-300 hover:text-white border border-slate-800"
              }`}
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            <span>Customer Admin Portal</span>
          </button>
        </div>
      </div>

      {/* Main Active View */}
      {isPortalActive ? <AdminPortal /> : <OnboardingStudio />}

      {/* Footer Compliance Bar */}
      <div className="pt-4 border-t border-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#14B8A6]" />
          CallColleague AI Receptionist Platform — Powered by Vapi, Twilio &
          Google Calendar Sync
        </span>
        <span>Sub-600ms Voice Latency • Multi-Tenant SaaS</span>
      </div>
    </div>
  );
}

export function CallColleagueWorkspace(
  props: CallColleagueWorkspaceProps
) {
  void props.isLightTheme;
  return (
    <CallColleagueProvider initialView="onboarding">
      <CallColleagueInnerWorkspace />
    </CallColleagueProvider>
  );
}

export default CallColleagueWorkspace;
