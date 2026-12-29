"use client";

import React, { Suspense, useState, useEffect, useSyncExternalStore } from "react";
import { ServiceBalances } from "./ServiceBalances";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ViaCodosLogo } from "./ViaCodosLogo";
import { useAuth } from "@/context/AuthContext";
import { SignOutButton } from "./SignOutButton";
import { ServiceSessionAction } from "./auth/ServiceSessionAction";
import {
  LayoutDashboard,
  Sun,
  Moon,
  X,
  ChevronRight,
} from "lucide-react";

const THEME_EVENT = "codos-theme-change";

function subscribeTheme(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(THEME_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(THEME_EVENT, onStoreChange);
  };
}

function getThemeSnapshot(): "dark" | "light" {
  try {
    return localStorage.getItem("codos-theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function getServerThemeSnapshot(): "dark" | "light" {
  return "dark";
}

function ApiMarketplaceBalance() {
  const pathname = usePathname();
  if (pathname !== "/apis" && !pathname.startsWith("/apis/")) return null;
  return <ServiceBalances service="prepaidCents" />;
}

type NavItem = { label: string; href: string };

const NAV_ITEMS: NavItem[] = [
  { label: "Services", href: "#services" },
  { label: "Call Colleague", href: "#voice-service" },
  { label: "Sky Beak LLM", href: "#llm-service" },
  { label: "Console", href: "/console" },
  { label: "Model Hub", href: "/models" },
  { label: "API Marketplace", href: "/apis" },
  { label: "Pricing", href: "#pricing" },
];

function navHref(href: string) {
  return href.startsWith("#") ? "/" + href : href;
}

function NavbarPill({
  isLight,
  activeLabel,
  onNavClick,
}: {
  isLight: boolean;
  activeLabel: string;
  onNavClick: (e: React.MouseEvent<HTMLAnchorElement>, item: NavItem) => void;
}) {
  return (
    <nav
      className={`hidden xl:flex items-center gap-0.5 2xl:gap-1 p-1 rounded-full backdrop-blur-2xl border shrink-0 transition-colors duration-300 ${
        isLight
          ? "bg-white/90 border-slate-200 shadow-[0_8px_28px_rgba(11,11,12,0.08)]"
          : "bg-[#0F172A]/65 border-[#F1F5F9]/[0.16] shadow-[0_8px_32px_rgba(0,0,0,0.35)]"
      }`}
      aria-label="Primary Navigation"
    >
      {NAV_ITEMS.map((item) => {
        const isActive = activeLabel === item.label;
        return (
          <Link
            key={item.label}
            href={navHref(item.href)}
            onClick={(e) => onNavClick(e, item)}
            aria-current={isActive ? "page" : undefined}
            className={`relative px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-300 flex items-center gap-1.5 ${
              isActive
                ? isLight
                  ? "bg-[#14213D] !text-[#FFFFFF] shadow-sm font-semibold"
                  : "bg-[#F1F5F9]/[0.14] text-[#F1F5F9] shadow-inner border border-[#F1F5F9]/15"
                : isLight
                ? "text-[#0B0B0C]/80 hover:text-[#14213D] hover:bg-[#14213D]/[0.08]"
                : "text-[#F1F5F9]/75 hover:text-[#F1F5F9] hover:bg-[#F1F5F9]/[0.06]"
            }`}
          >
            {isActive && (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isLight
                    ? "bg-[#FFFFFF]"
                    : "bg-[#14B8A6] shadow-[0_0_8px_#14B8A6]"
                }`}
              />
            )}
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function RouteAwareNavbarPill({
  isLight,
  activeHashNav,
  onNavClick,
}: {
  isLight: boolean;
  activeHashNav: string;
  onNavClick: (e: React.MouseEvent<HTMLAnchorElement>, item: NavItem) => void;
}) {
  const pathname = usePathname();
  let activeLabel = activeHashNav;
  if (pathname === "/apis" || pathname.startsWith("/apis/")) {
    activeLabel = "API Marketplace";
  } else if (pathname === "/models" || pathname.startsWith("/models/")) {
    activeLabel = "Model Hub";
  } else if (pathname === "/console" || pathname.startsWith("/console/")) {
    activeLabel = "Console";
  }
  return (
    <NavbarPill
      isLight={isLight}
      activeLabel={activeLabel}
      onNavClick={onNavClick}
    />
  );
}

interface NavbarProps {
  activeView?: "landing" | "dashboard";
  onToggleView?: (view: "landing" | "dashboard") => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeView = "landing",
  onToggleView,
}) => {
  const [activeHashNav, setActiveHashNav] = useState("Services");
  const [scrolled, setScrolled] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );
  const { user, authRecoveryRequired } = useAuth();
  const showSessionAction = !user || authRecoveryRequired;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", nextTheme);
    localStorage.setItem("codos-theme", nextTheme);
    window.dispatchEvent(new Event(THEME_EVENT));
  };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const handleNavClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    item: NavItem
  ) => {
    // External routes (not hash anchors) — let Link handle client navigation
    if (!item.href.startsWith("#")) return;
    const targetId = item.href.replace("#", "");
    const isServiceCard =
      targetId === "voice-service" ||
      targetId === "llm-service";
    const servicesSection = document.getElementById("services");
    const targetEl = document.getElementById(targetId);

    // On subpages like /apis or /models, the landing sections are absent —
    // let Link navigate back to /#<section>.
    if (!targetEl && !(isServiceCard && servicesSection)) return;

    e.preventDefault();
    setActiveHashNav(item.label);

    // Notify ServicesSection which card (if any) was explicitly selected
    window.dispatchEvent(
      new CustomEvent("codos:highlight-service", {
        detail: isServiceCard ? targetId : null,
      })
    );

    // On desktop (>= 1024px), both service cards sit side-by-side inside #services.
    // Scrolling to #services aligns the section title and both cards below the navbar.
    if (isServiceCard && window.innerWidth >= 1024 && servicesSection) {
      servicesSection.scrollIntoView({ behavior: "smooth", block: "start" });
      window.history.replaceState(null, "", item.href);
      return;
    }

    if (targetEl) {
      if (isServiceCard) {
        // On mobile/tablet (< 1024px), cards stack vertically — offset for fixed navbar
        const y =
          targetEl.getBoundingClientRect().top + window.scrollY - 88;
        window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
      } else {
        targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      window.history.replaceState(null, "", item.href);
    }
  };

  const isLight = theme === "light";

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 ${
        scrolled
          ? isLight
            ? "py-2.5 bg-white/95 backdrop-blur-2xl border-b border-[#0F172A]/10 shadow-lg"
            : "py-2.5 bg-[#0F172A]/85 backdrop-blur-2xl border-b border-[#F1F5F9]/10 shadow-2xl"
          : "py-4 bg-transparent"
      }`}
    >
      <div className="w-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
        {/* Upper Left: Official Via Codos (PVT) LTD Logo */}
        <Link
          href="/"
          className="flex items-center shrink-0 focus:outline-none group"
          aria-label="Via Codos Console Home"
        >
          <ViaCodosLogo size="sm" />
        </Link>

        {/* Center: Frosted Capsule Pill Navigation */}
        <Suspense
          fallback={
            <NavbarPill
              isLight={isLight}
              activeLabel={activeHashNav}
              onNavClick={handleNavClick}
            />
          }
        >
          <RouteAwareNavbarPill
            isLight={isLight}
            activeHashNav={activeHashNav}
            onNavClick={handleNavClick}
          />
        </Suspense>

        {/* Right: Light/Dark Theme Toggle Circle + Menu Circle */}
        <div className="flex items-center gap-2 shrink-0">
          {showSessionAction && <ServiceSessionAction serviceName="Codos" />}
          <Suspense fallback={null}>
            <ApiMarketplaceBalance />
          </Suspense>
          {user && !showSessionAction && <span className="hidden 2xl:inline-block max-w-32 truncate rounded-xl border border-[#14B8A6]/35 bg-[#0F172A]/65 px-3 py-2 text-xs font-semibold text-[#F1F5F9]" title={`Signed in as ${user.full_name} (${user.email})`}>{user.full_name}</span>}
          <SignOutButton className={isLight ? "whitespace-nowrap border border-[#14213D]/20 bg-[#14213D] text-white hover:bg-[#0B0B0C]" : "whitespace-nowrap border border-[#14B8A6]/40 bg-[#14B8A6]/15 text-[#F1F5F9] hover:bg-[#14B8A6]/25"} />
          {/* Theme Toggle Button (Sun / Moon) */}
          <button
            onClick={toggleTheme}
            title={
              isLight
                ? "Switch to Dark Theme (#0F172A)"
                : "Switch to light theme"
            }
            className={`w-9 h-9 rounded-full flex items-center justify-center shadow-lg transition-all duration-300 hover:scale-105 active:scale-95 cursor-pointer ${
              isLight
                ? "bg-[#14213D] !text-[#FFFFFF] hover:bg-[#0B0B0C]"
                : "bg-[#F1F5F9] text-[#0F172A] hover:bg-[#14B8A6]"
            }`}
            aria-label="Toggle Light/Dark Theme"
          >
            {isLight ? (
              <Moon className="w-4 h-4 stroke-[2.2]" />
            ) : (
              <Sun className="w-4 h-4 stroke-[2.2]" />
            )}
          </button>

          {/* Frosted Equal Menu Circle */}
          <button
            onClick={() => setDrawerOpen(!drawerOpen)}
            title="Console Quick Menu"
            aria-expanded={drawerOpen}
            className={`w-9 h-9 rounded-full backdrop-blur-xl border flex xl:hidden flex-col items-center justify-center gap-1.5 shadow-lg transition-all duration-300 hover:scale-105 cursor-pointer ${
              isLight
                ? "bg-[#14213D] border-[#14213D] !text-[#FFFFFF] hover:bg-[#0B0B0C]"
                : "bg-[#0F172A]/65 border-[#F1F5F9]/25 text-[#F1F5F9] hover:border-[#14B8A6]"
            }`}
            aria-label="Toggle Navigation Drawer"
          >
            {drawerOpen ? (
              <X className="w-4 h-4" />
            ) : (
              <>
                <span className="w-3.5 h-[1.8px] rounded-full bg-[#FFFFFF]" />
                <span className="w-3.5 h-[1.8px] rounded-full bg-[#FFFFFF]" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Quick Console Drawer */}
      {drawerOpen && (
        <div
          className={`xl:hidden max-w-md ml-auto mr-6 sm:mr-12 mt-3 rounded-3xl backdrop-blur-2xl border p-5 shadow-2xl space-y-4 animate-in fade-in slide-in-from-top-3 duration-200 ${
            isLight
              ? "bg-[#F1F5F9]/95 border-[#0B0B0C]/15 text-[#0B0B0C]"
              : "bg-[#0F172A]/95 border-[#F1F5F9]/20 text-[#F1F5F9]"
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#F1F5F9]/10 pb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-[#F1F5F9]/70">
              Codos Console Quick Access
            </span>
          </div>

          <div className="space-y-1">
            {NAV_ITEMS.map((link) => (
              <Link
                key={link.label}
                href={navHref(link.href)}
                onClick={(e) => {
                  handleNavClick(e, link);
                  setDrawerOpen(false);
                }}
                className="px-3.5 py-2 rounded-xl text-sm text-[#F1F5F9]/90 hover:bg-[#14B8A6]/10 flex items-center justify-between transition-colors"
              >
                <span>{link.label}</span>
                <ChevronRight className="w-4 h-4 text-[#14B8A6]" />
              </Link>
            ))}
          </div>

          <div className="pt-2 border-t border-[#F1F5F9]/10 flex flex-col gap-2.5">
            {onToggleView && (
              <button
                onClick={() => {
                  onToggleView(
                    activeView === "landing" ? "dashboard" : "landing"
                  );
                  setDrawerOpen(false);
                }}
                className="codos-cta-btn w-full py-2.5 rounded-full bg-[#14B8A6] hover:bg-[#0D9488] text-[#0F172A] text-xs font-bold flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>
                  {activeView === "landing"
                    ? "Open Interactive Console Dashboard ↗"
                    : "Return to Landing Page"}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
