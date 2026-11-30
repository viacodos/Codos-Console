"use client";

import { useRouter } from "next/navigation";
import { InteractiveConsoleDashboard } from "@/components/InteractiveConsoleDashboard";

function Console() {
  const router = useRouter();

  const handleReturnToLanding = () => {
    router.push("/");
  };

  return <InteractiveConsoleDashboard onReturnToLanding={handleReturnToLanding} />;
}

export default function ConsolePage() {
  return <Console />;
}
