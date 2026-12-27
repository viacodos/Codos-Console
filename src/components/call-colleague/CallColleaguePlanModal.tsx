"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useOnboardingStore } from "./CallColleagueContext";
import { Button, Modal } from "./ui";

const PLAN_PRICES = {
  starter: { name: "Starter Receptionist", price: 99, annualMonthlyPrice: 84 },
  growth: { name: "Growth Autonomous", price: 199, annualMonthlyPrice: 169 },
  enterprise: { name: "Pro Multi-Line", price: 399, annualMonthlyPrice: 339 },
};

export function CallColleaguePlanModal({
  isOpen,
  onClose,
  onSuccess,
  billingCycle = "monthly",
  canDeployLive = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
  billingCycle?: "monthly" | "annual";
  canDeployLive?: boolean;
}) {
  const { planTier } = useOnboardingStore();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const selected = PLAN_PRICES[planTier];
  const displayPrice =
    billingCycle === "annual" ? selected.annualMonthlyPrice : selected.price;
  return <Modal isOpen={isOpen} onClose={onClose} title={canDeployLive ? "Confirm & Deploy Live AI Agent" : "Confirm Call Colleague Plan"}>
    <div className="space-y-4">
      <div className="rounded-xl border border-[#14B8A6]/35 bg-[#14B8A6]/10 p-4">
        <h4 className="font-bold text-white">{selected.name}</h4>
        <p className="mt-1 text-sm text-slate-300">
          ${displayPrice} / month at launch
          {billingCycle === "annual" && " (billed annually, 15% off)"}
        </p>
      </div>
      <p className="text-xs text-slate-300">Signed in as {user?.full_name} ({user?.email}). {canDeployLive ? "Your account is cleared for live provisioning." : "Your selected plan and setup will be saved to this Codos account."}</p>
      <p className="text-xs text-slate-400">
        {canDeployLive
          ? "Confirming now will provision your Vapi voice assistant, bind your selected phone route, and launch your Customer Portal."
          : "Billing via Polar.sh will be enabled at launch. No payment is collected now. Once activated, you can deploy this saved setup live."}
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="button" isLoading={busy} onClick={async () => { setBusy(true); try { await onSuccess(); } finally { setBusy(false); } }}><Check className="h-4 w-4" /> {canDeployLive ? "Deploy Live AI Agent" : "Confirm Plan & Continue"}</Button>
      </div>
    </div>
  </Modal>;
}
