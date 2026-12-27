"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { Navbar } from "@/components/Navbar";
import { HeroSection } from "@/components/HeroSection";
import { ServicesSection } from "@/components/ServicesSection";
import { UnifiedArchitecture } from "@/components/UnifiedArchitecture";
import { PricingSection } from "@/components/PricingSection";
import { SeoFooter } from "@/components/SeoFooter";
import { InteractiveConsoleDashboard } from "@/components/InteractiveConsoleDashboard";
import {
  LandingScrollProgressAndClouds,
  ScrollCloudReveal,
} from "@/components/ScrollCloudReveal";

export default function Home() {
  const router = useRouter();
  const { user } = useAuth();
  const [view, setView] = useState<"landing" | "dashboard">("landing");
  const [initialTab, setInitialTab] = useState<"overview" | "voice" | "llm">("overview");

  const handleOpenDashboard = (tab: "overview" | "voice" | "llm" = "overview") => {
    if (user) {
      router.push(tab === "overview" ? "/console" : `/console#${tab}`);
      return;
    }
    setInitialTab(tab);
    setView("dashboard");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleReturnToLanding = () => {
    setView("landing");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (view === "dashboard") {
    return (
      <InteractiveConsoleDashboard
        initialTab={initialTab}
        onReturnToLanding={handleReturnToLanding}
      />
    );
  }

  return (
    <div className="landing-home min-h-screen bg-[#0F172A] text-[#F1F5F9] flex flex-col selection:bg-[#14B8A6] selection:text-[#0F172A] relative">
      {/* Scroll Progress Bar, Drifting Cloud Mist & Section Navigator Dots */}
      <LandingScrollProgressAndClouds />

      {/* Top Navigation */}
      <Navbar activeView="landing" onToggleView={() => handleOpenDashboard("overview")} />

      {/* Main Content Area */}
      <main className="flex-1 relative z-10">
        {/* Hero Section with Glassmorphic Floating Stack */}
        <HeroSection onOpenDashboard={() => handleOpenDashboard("overview")} />

        {/* Core Services Showcase (AI Call Colleague and LLM Studio) */}
        <ServicesSection onSelectService={(serviceId) => handleOpenDashboard(serviceId)} />

        {/* Unified Architecture & Developer SDKs */}
        <UnifiedArchitecture />

        {/* Transparent Unified Pricing */}
        <PricingSection onGetStarted={() => handleOpenDashboard("overview")} />
      </main>

      {/* Semantic SEO Footer */}
      <SeoFooter />
    </div>
  );
}
