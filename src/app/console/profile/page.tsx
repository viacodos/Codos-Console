"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { AuthGate } from "@/components/AuthGate";
import { InteractiveConsoleDashboard } from "@/components/InteractiveConsoleDashboard";
import { useAuth } from "@/context/AuthContext";

export default function ConsoleProfilePage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  useEffect(() => { if (!loading && user?.role === "admin") router.replace("/admin/workspace"); }, [loading, user, router]);
  if (user?.role === "admin") return null;
  return <AuthGate><InteractiveConsoleDashboard initialTab="profile" onReturnToLanding={() => router.push("/")} /></AuthGate>;
}
