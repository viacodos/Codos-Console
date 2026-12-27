"use client";

import { useAuth } from "@/context/AuthContext";
import { Headphones, ShieldCheck } from "lucide-react";
import "./call-colleague/workspace.css";
import { ServiceSessionAction } from "@/components/auth/ServiceSessionAction";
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

function WorkspaceHeader() {
  const { user, loading, authRecoveryRequired } = useAuth();
  return (
    <header className="cc-heading">
      <div className="flex items-center gap-3">
        <span className="cc-logo"><Headphones size={22} /></span>
        <div>
          <h1>Call Colleague</h1>
          <p className="hidden sm:block">Manage your AI receptionist</p>
        </div>
      </div>
      {!loading && (!user || authRecoveryRequired) && (
        <ServiceSessionAction serviceName="Call Colleague" />
      )}
    </header>
  );
}

function CallColleagueInnerWorkspace() {
  const { activeView } = useCallColleagueNavigation();

  const isPortalActive =
    activeView === "dashboard" || activeView === "login";

  return (
    <div className="call-colleague-root flex min-w-0 flex-col gap-4 animate-in fade-in duration-200">
      <WorkspaceHeader />

      {/* Main Active View */}
      {isPortalActive ? <AdminPortal /> : <OnboardingStudio />}

      {/* Footer Compliance Bar */}
      <div className="pt-4 border-t border-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#14B8A6]" />
          CallColleague AI Receptionist Platform — Powered by Vapi, Twilio &
          Google Calendar Sync
        </span>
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
