"use client";

import { useRouter } from "next/navigation";
import { AuthGate } from "@/components/AuthGate";
import { InteractiveConsoleDashboard } from "@/components/InteractiveConsoleDashboard";

export default function ConsoleProfilePage() {
  const router = useRouter();
  return <AuthGate><InteractiveConsoleDashboard initialTab="profile" onReturnToLanding={() => router.push("/")} /></AuthGate>;
}
