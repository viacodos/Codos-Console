"use client";

import { OverviewSkeleton } from "./OverviewSkeleton";
import React, { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import ServiceAuthModal from "@/components/auth/ServiceAuthModal";
import { PhoneIncoming, Copy, CheckCircle2, Pause, Play, Sparkles, Building2, LayoutDashboard, PhoneCall, CalendarCheck, Settings, PhoneForwarded, PlusCircle, Calendar, X, ArrowRight, Lock, Mail, ShieldCheck, RefreshCw, KeyRound, BarChart3 } from "lucide-react";
import { api } from "./hooks";
import { DeveloperApiView } from "./DeveloperApiView";
import { useAdminStore, useCallColleagueNavigation } from "./CallColleagueContext";
import { Card, Button, Badge, Input, Select, Modal, cn, triggerConfetti } from "./ui";
import { MetricsOverview } from "./MetricsOverview";
export { MetricsOverview };
import { CallDetailModal, CallLogsTable } from "./CallHistory";
export { CallDetailModal, CallLogsTable };
import { BookingsManager } from "./BookingsManager";
export { BookingsManager };
import { CustomerUsageView } from "./CustomerUsageView";
export { CustomerUsageView };
import { AgentSettingsView } from "./AgentSettingsView";
export { AgentSettingsView };

export type AdminTabType =
  | "overview"
  | "calls"
  | "bookings"
  | "usage"
  | "settings"
  | "telephony"
  | "api";

export const AdminLoginPage: React.FC = () => {
  const { login, switchDemoTenant } = useAdminStore();
  const { navigateTo } = useCallColleagueNavigation();

  const [email, setEmail] = useState("owner@luxehairlounge.com");
  const [password, setPassword] = useState("••••••••••••");
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setTimeout(() => {
      login(email);
      setIsLoading(false);
      navigateTo("dashboard");
    }, 500);
  };

  const handleQuickDemo = (preset: "salon" | "clinic") => {
    switchDemoTenant(preset);
    navigateTo("dashboard");
  };

  return (
    <div className="max-w-md mx-auto py-6">
      <div className="text-center mb-6">
        <div className="w-12 h-12 rounded-2xl bg-[#14B8A6] flex items-center justify-center mx-auto mb-3 shadow-lg shadow-[#14B8A6]/30">
          <PhoneCall className="w-6 h-6 text-[#0F172A] stroke-[2.2]" />
        </div>
        <Badge variant="info" className="mb-2">
          Customer Portal
        </Badge>
        <h1 className="text-2xl font-extrabold text-white">
          Sign in to CallColleague<span className="text-[#14B8A6]">.ai</span>
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Listen to call recordings, manage AI bookings, and update your
          agent&apos;s brain.
        </p>
      </div>

      <Card>
        <form onSubmit={handleLogin} className="space-y-4">
          <Input
            label="Work Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            icon={<Mail className="w-4 h-4" />}
            required
          />
          <Input
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            icon={<Lock className="w-4 h-4" />}
            required
          />

          <Button
            type="submit"
            size="lg"
            className="w-full"
            isLoading={isLoading}
          >
            Sign In to Dashboard <ArrowRight className="w-4 h-4" />
          </Button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-800/80">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 text-center mb-3">
            Instant 1-Click Demo Workspaces
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleQuickDemo("salon")}
              className="p-3 rounded-xl bg-slate-950 hover:bg-slate-900 border border-slate-800 hover:border-[#14B8A6]/50 text-left transition cursor-pointer"
            >
              <span className="text-base block mb-1">💇‍♀️</span>
              <span className="text-xs font-bold text-white block">
                Luxe Hair Salon
              </span>
              <span className="text-[10px] text-slate-400">
                5 Calls • 4 Bookings
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleQuickDemo("clinic")}
              className="p-3 rounded-xl bg-slate-950 hover:bg-slate-900 border border-slate-800 hover:border-[#14B8A6]/50 text-left transition cursor-pointer"
            >
              <span className="text-base block mb-1">🦷</span>
              <span className="text-xs font-bold text-white block">
                Apex Dental Clinic
              </span>
              <span className="text-[10px] text-slate-400">
                Urgent Transfer Demo
              </span>
            </button>
          </div>
        </div>
      </Card>

      <div className="mt-5 flex items-center justify-between text-xs text-slate-400 px-1">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#14B8A6]" /> HIPAA & SOC2 Ready
        </span>
        <button
          onClick={() => navigateTo("onboarding")}
          className="text-[#14B8A6] hover:text-[#2DD4BF] font-medium cursor-pointer"
        >
          Create New AI Agent →
        </button>
      </div>
    </div>
  );
};

export const AdminPortal: React.FC = () => {
  const {
    user: authUser,
    isAuthenticated: isCodosAuthenticated,
    loading: authLoading,
  } = useAuth();
  const {
    user,
    agents,
    agentsLoaded,
    activityError,
    vapiSyncStatus,
    isAuthenticated,
    selectAgent,
    toggleAgentActive,
    simulateIncomingCall,
    retrySync,
    switchDemoTenant,
  } = useAdminStore();
  const { activeView, navigateTo } = useCallColleagueNavigation();

  const [activeTab, setActiveTab] = useState<AdminTabType>(() => {
    if (typeof window === "undefined") return "overview";
    const saved = window.sessionStorage.getItem("cc_admin_tab_v1") as AdminTabType | null;
    return saved &&
      ["overview", "calls", "bookings", "usage", "settings", "telephony", "api"].includes(saved)
      ? saved
      : "overview";
  });

  const selectPortalTab = (tab: AdminTabType) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem("cc_admin_tab_v1", tab);
    }
  };
  const [copied, setCopied] = useState(false);
  const [pauseTarget, setPauseTarget] = useState<string | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [liveCallToast, setLiveCallToast] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [previewDemoMode, setPreviewDemoMode] = useState(false);
  const [gcalBannerDismissed, setGcalBannerDismissed] = useState(false);

  const isPlatformAdmin = authUser?.role === "admin";
  const realAgents = agents.filter(
    (a) => !a.id.startsWith("ag_demo_") && a.id !== "usr_demo_01"
  );
  const showDemoPresets =
    !isCodosAuthenticated || isPlatformAdmin || realAgents.length === 0;
  const isRealAgentSelected = Boolean(
    user && realAgents.some((a) => a.id === user.id)
  );
  const canSimulateCall = !isRealAgentSelected;

  if (authLoading || (isCodosAuthenticated && !agentsLoaded)) return <OverviewSkeleton toolbar />;
  if (activityError && !realAgents.length) return <p role="alert">{activityError}</p>;

  if (activeView === "login" || !isAuthenticated || !user) {
    return <AdminLoginPage />;
  }

  if (
    isCodosAuthenticated &&
    !authLoading &&
    agentsLoaded &&
    realAgents.length === 0 &&
    !isPlatformAdmin &&
    !previewDemoMode
  ) {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <Card className="p-8 text-center space-y-5 border-[#14B8A6]/30">
          <div className="w-14 h-14 rounded-2xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-[#14B8A6] flex items-center justify-center mx-auto">
            <PhoneCall className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold text-white">
              Launch Your First AI Receptionist
            </h2>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              Create your 24/7 AI voice agent to answer calls, book Google
              Calendar appointments, and log live call transcripts here.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Button
              type="button"
              size="lg"
              variant="primary"
              onClick={() => navigateTo("onboarding")}
            >
              <PlusCircle className="w-4 h-4" /> Create Your First AI Agent
            </Button>
            <Button
              type="button"
              size="lg"
              variant="outline"
              onClick={() => setPreviewDemoMode(true)}
            >
              Preview Demo Workspace
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const copyPhone = () => {
    navigator.clipboard.writeText(user.virtualPhoneNumber);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSimulateCall = () => {
    setIsSimulating(true);
    setLiveCallToast(
      `Incoming call on ${user.virtualPhoneNumber} — ${user.voicePersona.name} is answering...`
    );

    setTimeout(() => {
      simulateIncomingCall();
      setIsSimulating(false);
      setLiveCallToast(
        "Call completed! Appointment booked & synced to calendar."
      );
      triggerConfetti();
      setTimeout(() => setLiveCallToast(null), 3500);
    }, 1400);
  };

  const currentSelectValue = isRealAgentSelected
    ? user.id
    : user.id === "ag_demo_clinic" || user.businessName.toLowerCase().includes("dental")
      ? "preset:clinic"
      : "preset:salon";

  const navItems: {
    id: AdminTabType;
    label: string;
    icon: React.ElementType;
  }[] = [
      { id: "overview", label: "Overview", icon: LayoutDashboard },
      { id: "calls", label: "Call Logs", icon: PhoneCall },
      { id: "bookings", label: "Appointments", icon: CalendarCheck },
      ...(isPlatformAdmin
        ? [{ id: "usage" as const, label: "Customer Usage", icon: BarChart3 }]
        : []),
      { id: "settings", label: "Agent Brain", icon: Settings },
      { id: "telephony", label: "Phone & Divert", icon: PhoneForwarded },
      { id: "api", label: "Developer API", icon: KeyRound },
    ];

  return (
    <div className="space-y-5 min-w-0">
      {/* Customer Portal Workspace Header (Non-sticky so full viewport scrolls cleanly) */}
      <div className="cc-toolbar space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5 [&>div:first-child]:min-w-0 [&>div:first-child]:max-w-full">
            <Select
              size="sm"
              aria-label="Switch AI Agent Workspace"
              icon={<Building2 className="w-4 h-4 text-[#14B8A6]" />}
              value={currentSelectValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val.startsWith("preset:")) {
                  switchDemoTenant(
                    val.replace("preset:", "") as "salon" | "clinic"
                  );
                } else {
                  selectAgent(val);
                }
              }}
              groups={[
                ...(realAgents.length > 0
                  ? [
                      {
                        label: "Your Provisioned AI Agents",
                        options: realAgents.map((ag) => ({
                          value: ag.id,
                          label: `${ag.businessName} (${
                            ag.industry === "custom" && ag.customIndustry
                              ? ag.customIndustry
                              : ag.industry
                          })`,
                        })),
                      },
                    ]
                  : []),
                ...(showDemoPresets
                  ? [
                      {
                        label: "Demo Presets",
                        options: [
                          { value: "preset:salon", label: "Demo: Luxe Hair Salon" },
                          {
                            value: "preset:clinic",
                            label: "Demo: Apex Dental Clinic",
                          },
                        ],
                      },
                    ]
                  : []),
              ]}
              className="w-full min-w-0 sm:w-[230px]"
            />

            <div className="flex items-center gap-2 bg-slate-950/90 border border-slate-800 px-3 py-1.5 rounded-xl">
              <span className="text-[11px] text-slate-400">Line</span>
              <span className="text-xs font-mono font-bold text-[#14B8A6]">
                {user.virtualPhoneNumber || "Unassigned"}
              </span>
              <button
                disabled={!user.virtualPhoneNumber}
                aria-label={copied ? "Phone number copied" : "Copy phone number"}
                onClick={copyPhone}
                className="text-slate-400 hover:text-white transition cursor-pointer"
                title="Copy Phone Number"
              >
                {copied ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs font-semibold">
              <span role="status" className={cn("flex items-center gap-1.5",
                vapiSyncStatus === "failed" ? "text-rose-400" :
                vapiSyncStatus === "syncing" ? "text-amber-500" :
                user.agentActive && isRealAgentSelected ? "text-teal-500" : "text-slate-400"
              )}>
                <span aria-hidden="true" className="size-2 rounded-full bg-current" />
                {vapiSyncStatus === "failed" ? "Sync failed" :
                  vapiSyncStatus === "syncing" ? "Syncing..." :
                  !user.agentActive ? "Inactive" : isRealAgentSelected ? "Live" : "Demo preview"}
              </span>
              {vapiSyncStatus === "failed" && (
                <Button size="sm" variant="secondary" onClick={retrySync}>
                  <RefreshCw className="size-3.5" /> Retry
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {vapiSyncStatus !== "failed" && (
              <Button
                size="sm"
                variant={user.agentActive ? "outline" : "secondary"}
                disabled={vapiSyncStatus === "syncing"}
                onClick={() => user.agentActive ? setPauseTarget(user.id) : toggleAgentActive()}
              >
                {user.agentActive ? <Pause size={14} /> : <Play size={14} />}
                {user.agentActive ? "Pause agent" : "Resume agent"}
              </Button>
            )}

            {canSimulateCall && (
              <Button
                size="sm"
                variant="outline"
                onClick={handleSimulateCall}
                isLoading={isSimulating}
              >
                <PhoneIncoming className="w-3.5 h-3.5" />
                <span>Simulate Call</span>
              </Button>
            )}

            <Button
              size="sm"
              variant="primary"
              onClick={() => navigateTo("onboarding")}
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>New Agent</span>
            </Button>
          </div>
        </div>

        {liveCallToast && (
          <div className="px-4 py-2 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/40 flex items-center justify-between text-xs text-teal-100">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#14B8A6] animate-spin" />
              <span>{liveCallToast}</span>
            </div>
            <Badge variant="info">Live Webhook Event</Badge>
          </div>
        )}

        {/* Dedicated Full-Width Navigation Tabs */}
        <nav className="cc-tabs" aria-label="Agent workspace">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-current={activeTab === id ? "page" : undefined}
              onClick={event => {
                selectPortalTab(id);
                event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}>
              <Icon size={16} />{label}
            </button>
          ))}
        </nav>
      </div>

      {/* Guest Notice Banner */}
      {!authLoading && !isCodosAuthenticated && (
        <div className="rounded-2xl border border-[#14B8A6]/35 bg-[#14B8A6]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-slate-200">
            <Lock className="w-4 h-4 text-[#14B8A6] shrink-0 mt-0.5" />
            <div>
              <strong className="text-white block">
                Demo workspace
              </strong>
              Sign in to manage your agents and view live calls.
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={() => setAuthModalOpen(true)}
            className="shrink-0"
          >
            Login / Sign Up
          </Button>
        </div>
      )}

      {/* Main Portal Content */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {isRealAgentSelected &&
            !user.googleCalendarConnected &&
            user.googleCalendarConfigured !== false &&
            !gcalBannerDismissed && (
              <div className="rounded-2xl border border-[#14B8A6]/35 bg-[#14B8A6]/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs text-slate-200">
                  <Calendar className="w-4 h-4 text-[#14B8A6] shrink-0" />
                  <span>
                    <strong className="text-white">
                      Google Calendar not connected:
                    </strong>{" "}
                    Connect your calendar so {user.voicePersona.name} checks
                    real free/busy slots before booking.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      if (typeof window !== "undefined") {
                        window.sessionStorage.setItem(
                          "cc_brain_subtab_v1",
                          "schedule"
                        );
                      }
                      selectPortalTab("settings");
                    }}
                  >
                    Connect Google Calendar <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                  <button
                    type="button"
                    onClick={() => setGcalBannerDismissed(true)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer"
                    aria-label="Dismiss Google Calendar prompt"
                    title="Dismiss"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

          <MetricsOverview />

          <div className="cc-recent grid grid-cols-1 gap-5">
            <CallLogsTable
              limit={4}
              onViewAll={() => selectPortalTab("calls")}
            />
            <BookingsManager
              limit={3}
              onViewAll={() => selectPortalTab("bookings")}
            />
          </div>
        </div>
      )}

      {activeTab === "calls" && <CallLogsTable />}

      {activeTab === "bookings" && <BookingsManager />}

      {activeTab === "usage" &&
        (isPlatformAdmin ? (
          <CustomerUsageView onOpenCustomer={() => selectPortalTab("overview")} />
        ) : (
          <Card className="p-8 text-center space-y-3 border-amber-500/30 bg-slate-900/80">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-white">
              Admin Access Required
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Platform-wide customer usage & billing breakdowns are restricted
              to Codos administrators.
            </p>
            <div className="pt-1 flex justify-center">
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() => selectPortalTab("overview")}
              >
                Return to Overview
              </Button>
            </div>
          </Card>
        ))}

      {(activeTab === "settings" || activeTab === "telephony") && (
        <AgentSettingsView
          key={user.id}
          focusTelephony={activeTab === "telephony"}
        />
      )}

      {activeTab === "api" && <DeveloperApiView key={user.id} />}

      <Modal
        isOpen={pauseTarget === user.id && user.agentActive}
        onClose={() => setPauseTarget(null)}
        title="Pause agent?"
      >
        <p className="text-sm text-slate-300">
          The agent for <strong>{user.businessName}</strong> will stop answering incoming calls until you resume it.
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="outline" onClick={() => setPauseTarget(null)}>Cancel</Button>
          <Button
            variant="danger"
            disabled={vapiSyncStatus === "syncing" || vapiSyncStatus === "failed"}
            onClick={() => {
              setPauseTarget(null);
              toggleAgentActive();
            }}
          >
            <Pause size={14} /> Pause agent
          </Button>
        </div>
      </Modal>

      <ServiceAuthModal
        open={authModalOpen}
        serviceName="Call Colleague"
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
};
