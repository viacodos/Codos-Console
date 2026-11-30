"use client";

import { useRouter } from "next/navigation";
import { InteractiveConsoleDashboard } from "@/components/InteractiveConsoleDashboard";
import { AuthGate } from "@/components/AuthGate";

function Console() {
  const router = useRouter();

  const handleReturnToLanding = () => {
    router.push("/");
  };

  return <AuthGate><InteractiveConsoleDashboard onReturnToLanding={handleReturnToLanding} /></AuthGate>;
}

export default function ConsolePage() {
  return <Console />;
}
