"use client";

import React, { useState, useEffect } from "react";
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
  ShieldCheck,
  ArrowRight,
  Sun,
  Moon,
  UserRound,
} from "lucide-react";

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
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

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

  const toggleTheme = () => {
    const nextTheme = isLightTheme ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", nextTheme);
    localStorage.setItem("codos-theme", nextTheme);
  };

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

          {/* Theme Toggle Button */}
          <button
            onClick={toggleTheme}
            title={
              isLightTheme ? "Switch to Dark Theme" : "Switch to Light Theme"
            }
            className="codos-cta-btn w-8 h-8 rounded-full bg-[#14B8A6] text-[#0F172A] flex items-center justify-center shadow transition-all cursor-pointer"
            aria-label="Toggle Light/Dark Theme"
          >
            {isLightTheme ? (
              <Moon className="w-4 h-4" />
            ) : (
              <Sun className="w-4 h-4" />
            )}
          </button>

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
          className={`w-64 h-full overflow-y-auto border-r hidden md:flex flex-col justify-between p-4 flex-shrink-0 transition-colors duration-300 ${
            isLightTheme
              ? "bg-[#FFFFFF] border-[#0B0B0C]/12"
              : "bg-[#090E1A] border-[#F1F5F9]/10"
          }`}
        >
          <div className="space-y-5">
            <div
              className={`text-[11px] font-bold uppercase tracking-wider px-3 ${
                isLightTheme ? "text-[#0B0B0C]/60" : "text-[#F1F5F9]/50"
              }`}
            >
              Platform Services
            </div>

            <nav className="space-y-1.5">
              {[
                {
                  id: "overview",
                  label: "Dashboard Overview",
                  icon: LayoutDashboard,
                  badge: null,
                },
                ...(user?.role !== "admin" ? [{
                  id: "profile",
                  label: "My Profile & Workspace",
                  icon: UserRound,
                  badge: null,
                }] : []),
                {
                  id: "voice",
                  label: "Call Colleague",
                  icon: PhoneCall,
                  badge: "Live",
                },
                {
                  id: "llm",
                  label: "SkyBeak AI Models",
                  icon: BrainCircuit,
                  badge: "Multi",
                },
                {
                  id: "analytics",
                  label: "Usage & Analytics",
                  icon: BarChart3,
                  badge: null,
                },
                {
                  id: "billing",
                  label: "Billing & Invoices",
                  icon: CreditCard,
                  badge: null,
                },
              ].map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => selectTab(item.id as ConsoleTab)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all text-left cursor-pointer ${
                      isActive
                        ? "codos-cta-btn bg-[#14B8A6] text-[#0F172A] shadow-md"
                        : isLightTheme
                        ? "text-[#0B0B0C]/80 hover:bg-[#14213D]/10 hover:text-[#14213D]"
                        : "text-[#F1F5F9]/75 hover:bg-[#F1F5F9]/10 hover:text-[#F1F5F9]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon
                        className={`w-4 h-4 ${
                          isActive
                            ? ""
                            : isLightTheme
                            ? "text-[#14213D]"
                            : "text-[#14B8A6]"
                        }`}
                      />
                      <span>{item.label}</span>
                    </div>
                    {item.badge && (
                      <span
                        className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-bold ${
                          isActive
                            ? "bg-black/20 !text-[#FFFFFF]"
                            : isLightTheme
                            ? "bg-[#14213D]/12 text-[#14213D]"
                            : "bg-[#F1F5F9]/10 text-[#F1F5F9]/85"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom account info */}
          <div className="p-3.5 rounded-2xl glass-panel space-y-1.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#14B8A6]" />
              <span className="text-[11px] font-bold text-[#F1F5F9]">
                Enterprise Tier
              </span>
            </div>
            <p className="text-[10px] text-[#F1F5F9]/70 leading-tight">
              Single account governing both Codos Console services.
            </p>
          </div>
        </aside>

        {/* Right Dashboard Workspace */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-8">
          {/* Mobile Tab Navigation */}
          <div className="md:hidden flex gap-2 overflow-x-auto pb-2">
            {[
              { id: "overview", label: "Overview" },
              ...(user?.role !== "admin" ? [{ id: "profile", label: "Profile & Workspace" }] : []),
              { id: "voice", label: "Call Colleague" },
              { id: "llm", label: "Sky Beak LLM" },
              { id: "analytics", label: "Usage & Analytics" },
              { id: "billing", label: "Billing & Invoices" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => selectTab(t.id as ConsoleTab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  activeTab === t.id
                    ? "codos-cta-btn bg-[#14B8A6] text-[#0F172A]"
                    : "glass-panel text-[#F1F5F9]/80"
                }`}
              >
                {t.label}
              </button>
            ))}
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
