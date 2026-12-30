"use client";

import React, { useState, useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ServiceBalances } from "./ServiceBalances";
import { useAuth } from "@/context/AuthContext";
import { UserWorkspaceDashboard } from "./UserWorkspaceDashboard";
import { AccountMenu } from "./AccountMenu";
import { ViaCodosLogo } from "./ViaCodosLogo";
import { SkyBeakAiWorkspace } from "./SkyBeakAiWorkspace";
import { CallColleagueWorkspace } from "./CallColleagueWorkspace";
import Billing from "./Billing";
import { UsageAnalyticsDashboard } from "./analytics/UsageAnalyticsDashboard";
import { ConsoleOverview } from "./ConsoleOverview";
import {
  LayoutDashboard,
  PhoneCall,
  BrainCircuit,
  BarChart3,
  CreditCard,
  ArrowRight,
  UserRound,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";

const SIDEBAR_KEY = "codos-console-sidebar-collapsed";
const SIDEBAR_EVENT = "codos-console-sidebar-change";

function subscribeSidebar(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(SIDEBAR_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(SIDEBAR_EVENT, onStoreChange);
  };
}

function getSidebarSnapshot() {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

type ConsoleTab = "overview" | "profile" | "voice" | "llm" | "analytics" | "billing";

interface InteractiveConsoleDashboardProps {
  initialTab?: ConsoleTab;
  onReturnToLanding?: () => void;
}

export const InteractiveConsoleDashboard: React.FC<
  InteractiveConsoleDashboardProps
> = ({ initialTab = "overview", onReturnToLanding }) => {
  const [activeTab, setActiveTab] = useState<ConsoleTab>(initialTab);
  const [isLightTheme, setIsLightTheme] = useState(false);
  const sidebarCollapsed = useSyncExternalStore(
    subscribeSidebar,
    getSidebarSnapshot,
    () => false
  );
  const { user, dashboard } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const toggleSidebar = () => {
    try {
      window.localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed ? "0" : "1");
    } catch {
      // Ignore storage errors.
    }
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  };

  useEffect(() => {
    if (pathname !== "/console") return;
    const readTab = () => {
      const hash = window.location.hash.slice(1);
      setActiveTab(["voice", "llm", "analytics", "billing"].includes(hash) ? hash as ConsoleTab : "overview");
    };
    readTab();
    window.addEventListener("popstate", readTab);
    window.addEventListener("hashchange", readTab);
    return () => {
      window.removeEventListener("popstate", readTab);
      window.removeEventListener("hashchange", readTab);
    };
  }, [pathname]);

  // A guest can sign in from inside the landing page preview.
  useEffect(() => {
    if (pathname === "/" && user) {
      router.replace(activeTab === "overview" ? "/console" : `/console#${activeTab}`);
    }
  }, [pathname, user, activeTab, router]);

  const selectTab = (tab: ConsoleTab) => {
    if (tab === "profile") {
      router.push("/console/profile");
      return;
    }
    const href = tab === "overview" ? "/console" : `/console#${tab}`;
    if (pathname === "/console/profile") {
      router.push(href);
      return;
    }
    if (pathname === "/console" && activeTab !== tab) {
      window.history.pushState(null, "", href);
    }
    setActiveTab(tab);
  };

  useEffect(() => {
    const checkTheme = () => {
      setIsLightTheme(
        document.documentElement.getAttribute("data-theme") === "light"
      );
    };
    checkTheme();
    const observer = new MutationObserver(checkTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className={`codos-dashboard h-screen overflow-hidden flex flex-col antialiased transition-colors duration-300 ${
        isLightTheme
          ? "bg-[#FFFFFF] text-[#0B0B0C]"
          : "bg-[#0F172A] text-[#F1F5F9]"
      }`}
    >
      {/* Top Header Bar */}
      <header
        className={`h-16 border-b px-3 sm:px-6 flex items-center justify-between backdrop-blur-md sticky top-0 z-40 transition-colors duration-300 ${
          isLightTheme
            ? "bg-[#FFFFFF] border-[#0B0B0C]/12"
            : "bg-[#090E1A]/95 border-[#F1F5F9]/12"
        }`}
      >
        <ViaCodosLogo size="sm" />

        <div className="flex items-center gap-2 sm:gap-3">
          <ServiceBalances service={activeTab === "voice" ? "minutes" : activeTab === "llm" ? "tokens" : undefined} />

          {onReturnToLanding && (
            <button
              onClick={onReturnToLanding}
              aria-label="Exit to Landing"
              className="codos-cta-btn grid h-8 w-8 place-items-center rounded-full bg-[#14B8A6] text-[#0F172A] text-xs font-bold transition-all cursor-pointer sm:h-auto sm:w-auto sm:px-3.5 sm:py-1.5"
            >
              <ArrowRight className="h-4 w-4 sm:hidden" aria-hidden="true" />
              <span className="hidden sm:inline">Exit to Landing</span>
            </button>
          )}

          {user && <AccountMenu key={user.id} user={user} light={isLightTheme} onSelect={selectTab} />}
        </div>
      </header>

      {/* Main Body with Sidebar + Content */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Sidebar */}
        <aside
          className={`h-full border-r hidden md:flex flex-col justify-between flex-shrink-0 transition-[width,background-color,border-color] duration-200 ${
            sidebarCollapsed ? "w-[68px]" : "w-[248px]"
          } ${
            isLightTheme
              ? "bg-[#F8FAFC] border-slate-200"
              : "bg-[#0B1120] border-[#F1F5F9]/10"
          }`}
        >
          <div
            className={`flex h-11 shrink-0 items-center border-b px-3 ${
              sidebarCollapsed ? "justify-center" : "justify-between"
            } ${isLightTheme ? "border-slate-200/80" : "border-[#F1F5F9]/8"}`}
          >
            {!sidebarCollapsed && (
              <span
                className={`px-1 text-[10px] font-semibold uppercase tracking-[0.09em] ${
                  isLightTheme ? "text-slate-500" : "text-slate-500"
                }`}
              >
                Navigation
              </span>
            )}
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!sidebarCollapsed}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className={`grid h-7 w-7 cursor-pointer place-items-center rounded-lg border border-transparent transition-colors ${
                isLightTheme
                  ? "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                  : "text-slate-400 hover:bg-white/[0.06] hover:text-[#F1F5F9]"
              }`}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <div
            className={`flex-1 overflow-y-auto py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
              sidebarCollapsed ? "px-2.5 space-y-3" : "px-3 space-y-6"
            }`}
          >
            {(
              [
                {
                  title: "Workspace",
                  items: [
                    {
                      id: "overview" as ConsoleTab,
                      label: "Overview",
                      icon: LayoutDashboard,
                      status: undefined as "active" | "pending_billing" | undefined,
                    },
                    ...(user?.role !== "admin"
                      ? [
                          {
                            id: "profile" as ConsoleTab,
                            label: "Profile & Workspace",
                            icon: UserRound,
                            status: undefined as "active" | "pending_billing" | undefined,
                          },
                        ]
                      : []),
                  ],
                },
                {
                  title: "Services",
                  items: [
                    {
                      id: "voice" as ConsoleTab,
                      label: "Call Colleague",
                      icon: PhoneCall,
                      status: dashboard?.services?.call_colleague?.status,
                    },
                    {
                      id: "llm" as ConsoleTab,
                      label: "SkyBeak AI",
                      icon: BrainCircuit,
                      status: dashboard?.services?.skybeak?.status,
                    },
                  ],
                },
                {
                  title: "Insights & Billing",
                  items: [
                    {
                      id: "analytics" as ConsoleTab,
                      label: "Usage & Analytics",
                      icon: BarChart3,
                      status: undefined as "active" | "pending_billing" | undefined,
                    },
                    {
                      id: "billing" as ConsoleTab,
                      label: "Billing & Invoices",
                      icon: CreditCard,
                      status: undefined as "active" | "pending_billing" | undefined,
                    },
                  ],
                },
              ] as const
            ).map((section, sectionIdx) => (
              <div key={section.title} className="space-y-1.5">
                {sidebarCollapsed ? (
                  sectionIdx > 0 && (
                    <div
                      className={`mx-auto mb-2.5 h-px w-6 ${
                        isLightTheme ? "bg-slate-200" : "bg-white/10"
                      }`}
                      aria-hidden="true"
                    />
                  )
                ) : (
                  <div className="px-2.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-slate-500">
                    {section.title}
                  </div>
                )}

                <nav aria-label={section.title} className="space-y-0.5">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectTab(item.id)}
                        aria-current={isActive ? "page" : undefined}
                        aria-label={item.label}
                        title={sidebarCollapsed ? item.label : undefined}
                        className={`group relative w-full flex items-center rounded-xl border text-[13px] transition-all cursor-pointer ${
                          sidebarCollapsed
                            ? "justify-center px-0 py-2.5"
                            : "justify-between gap-2.5 px-3 py-2 text-left"
                        } ${
                          isActive
                            ? isLightTheme
                              ? "bg-[#0F766E]/10 text-[#0F172A] font-semibold border-[#0F766E]/20 shadow-[inset_3px_0_0_#0F766E]"
                              : "bg-[#14B8A6]/12 text-[#F1F5F9] font-semibold border-[#14B8A6]/25 shadow-[inset_3px_0_0_#2DD4BF]"
                            : isLightTheme
                              ? "text-slate-600 font-medium border-transparent hover:bg-slate-200/60 hover:text-slate-900"
                              : "text-[#94A3B8] font-medium border-transparent hover:bg-white/[0.04] hover:text-[#F1F5F9]"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 transition-colors ${
                              isActive
                                ? isLightTheme
                                  ? "text-[#0F766E]"
                                  : "text-[#2DD4BF]"
                                : isLightTheme
                                  ? "text-slate-400 group-hover:text-[#0F766E]"
                                  : "text-[#64748B] group-hover:text-[#2DD4BF]"
                            }`}
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && (
                            <span className="truncate">{item.label}</span>
                          )}
                        </span>
                        {item.status && (
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              sidebarCollapsed ? "absolute top-1.5 right-1.5" : ""
                            } ${
                              item.status === "active"
                                ? "bg-emerald-400"
                                : "bg-amber-400"
                            }`}
                            title={
                              item.status === "active"
                                ? "Active subscription"
                                : "Pending billing"
                            }
                            aria-label={
                              item.status === "active"
                                ? "Active subscription"
                                : "Pending billing"
                            }
                          />
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>
            ))}
          </div>

          {/* Bottom account footer */}
          <div
            className={`shrink-0 border-t p-3 ${
              isLightTheme ? "border-slate-200" : "border-[#F1F5F9]/10"
            }`}
          >
            {user ? (
              <div
                title={
                  sidebarCollapsed
                    ? `${user.full_name} (${user.email})`
                    : undefined
                }
                className={`flex items-center rounded-xl border ${
                  sidebarCollapsed
                    ? "justify-center p-1.5 border-transparent"
                    : "gap-2.5 p-2.5"
                } ${
                  isLightTheme
                    ? sidebarCollapsed
                      ? ""
                      : "border-slate-200 bg-white"
                    : sidebarCollapsed
                      ? ""
                      : "border-white/10 bg-white/[0.03]"
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold uppercase ${
                    isLightTheme
                      ? "bg-[#0F766E]/10 text-[#0F766E]"
                      : "bg-[#14B8A6]/15 text-[#2DD4BF]"
                  }`}
                  aria-hidden="true"
                >
                  {(user.full_name || user.email || "U")
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part[0])
                    .join("")}
                </div>
                {!sidebarCollapsed && (
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`truncate text-xs font-semibold ${
                          isLightTheme ? "text-slate-900" : "text-[#F1F5F9]"
                        }`}
                      >
                        {user.full_name}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                          user.role === "admin"
                            ? isLightTheme
                              ? "bg-sky-100 text-sky-800"
                              : "bg-sky-500/15 text-sky-300"
                            : dashboard && dashboard.onboarded_services.length > 0
                              ? isLightTheme
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-emerald-500/15 text-emerald-300"
                              : isLightTheme
                                ? "bg-slate-100 text-slate-600"
                                : "bg-white/10 text-slate-300"
                        }`}
                      >
                        {user.role === "admin"
                          ? "Admin"
                          : dashboard && dashboard.onboarded_services.length > 0
                            ? "Active"
                            : "Workspace"}
                      </span>
                    </div>
                    <p
                      className={`truncate text-[11px] ${
                        isLightTheme ? "text-slate-500" : "text-slate-400"
                      }`}
                      title={user.email}
                    >
                      {user.email}
                    </p>
                  </div>
                )}
              </div>
            ) : sidebarCollapsed ? (
              <div
                title="Guest Preview — Sign in for live workspace data"
                className="flex items-center justify-center p-1.5"
              >
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                    isLightTheme
                      ? "bg-slate-200/70 text-slate-600"
                      : "bg-white/10 text-slate-300"
                  }`}
                >
                  <UserRound className="h-4 w-4" aria-hidden="true" />
                </div>
              </div>
            ) : (
              <div
                className={`rounded-xl border p-2.5 ${
                  isLightTheme
                    ? "border-slate-200 bg-white"
                    : "border-white/10 bg-white/[0.03]"
                }`}
              >
                <div
                  className={`text-xs font-semibold ${
                    isLightTheme ? "text-slate-900" : "text-[#F1F5F9]"
                  }`}
                >
                  Guest Preview
                </div>
                <p
                  className={`mt-0.5 text-[11px] leading-snug ${
                    isLightTheme ? "text-slate-500" : "text-slate-400"
                  }`}
                >
                  Sign in for live workspace data.
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* Right Dashboard Workspace */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-8">
          {/* Mobile Tab Navigation */}
          <div className="md:hidden flex gap-1.5 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[
              { id: "overview", label: "Overview" },
              ...(user?.role !== "admin" ? [{ id: "profile", label: "Profile" }] : []),
              { id: "voice", label: "Call Colleague" },
              { id: "llm", label: "SkyBeak AI" },
              { id: "analytics", label: "Analytics" },
              { id: "billing", label: "Billing" },
            ].map((t) => {
              const isActive = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTab(t.id as ConsoleTab)}
                  aria-current={isActive ? "page" : undefined}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    isActive
                      ? isLightTheme
                        ? "bg-[#0F766E]/10 border-[#0F766E]/25 text-[#0F766E]"
                        : "bg-[#14B8A6]/15 border-[#14B8A6]/35 text-[#2DD4BF]"
                      : isLightTheme
                        ? "border-slate-200 bg-slate-50 text-slate-600"
                        : "border-white/10 bg-white/[0.03] text-slate-400"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* ========================================================
              VIEW 1: OVERVIEW TAB
             ======================================================== */}
          {activeTab === "overview" && (
            <ConsoleOverview isLightTheme={isLightTheme} onSelectTab={selectTab} />
          )}

          {activeTab === "profile" && (
            <UserWorkspaceDashboard launch={selectTab} isLightTheme={isLightTheme} />
          )}

          {/* ========================================================
              VIEW 2: AI CALL COLLEAGUE SERVICE TAB
             ======================================================== */}
          {activeTab === "voice" && (
            <CallColleagueWorkspace isLightTheme={isLightTheme} />
          )}

          {/* ========================================================
              VIEW 3: SKYBEAK AI SUITE (MODELS, INDUSTRY, CHATBOT & CUSTOM TRAINING)
             ======================================================== */}
          {activeTab === "llm" && (
            <SkyBeakAiWorkspace
              initialSubView="models"
              isLightTheme={isLightTheme}
            />
          )}

          {/* Usage & Analytics tab */}
          {activeTab === "analytics" && (
            user ? (
              <UsageAnalyticsDashboard
                key={user.id}
                onNavigateConsoleTab={(tab) => selectTab(tab)}
              />
            ) : (
              <div className="p-12 rounded-3xl glass-panel text-center space-y-4">
                <BarChart3 className="w-10 h-10 text-[#14B8A6] mx-auto" />
                <h2 className="text-xl font-bold text-[#F1F5F9]">Usage &amp; Analytics</h2>
                <p className="text-xs text-[#F1F5F9]/75 max-w-md mx-auto">
                  Sign in to inspect your real service balances, usage trends, alerts, and downloadable reports.
                </p>
                <Link
                  href="/console#analytics"
                  className="codos-cta-btn inline-flex px-4 py-2 rounded-xl bg-[#14B8A6] text-[#0F172A] text-xs font-bold"
                >
                  Sign in to Console
                </Link>
              </div>
            )
          )}

          {activeTab === "billing" && (user ? <Billing key={user.id}/> :
            <section className="glass-panel rounded-2xl p-6"><h2 className="text-xl font-bold">Billing &amp; Invoices</h2><Link href="/console#billing">Sign in to view your billing records</Link></section>)}
        </main>
      </div>
    </div>
  );
};
