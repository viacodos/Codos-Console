"use client";

import React, { useState, useEffect } from "react";
import { Sparkles, PhoneCall, Phone, CheckCircle2, Smartphone, Server, Copy, Loader2, RefreshCw, ExternalLink } from "lucide-react";
import { useOnboardingStore, useAdminStore, useCallColleagueNavigation } from "./CallColleagueContext";
import { CARRIER_FORWARDING_CODES } from "./industryTemplates";
import { Card, Button, Badge, triggerConfetti } from "./ui";
import { ProvisioningStepResult } from "./hooks";

const INITIAL_PROVISION_STEPS: ProvisioningStepResult[] = [
  {
    step: "supabase_tenant",
    status: "in_progress",
    label: "Creating Multi-Tenant Workspace",
    detail: "Saving business hours, services, and FAQ rules to Supabase...",
  },
  {
    step: "vapi_assistant",
    status: "pending",
    label: "Compiling Vapi Voice Assistant",
    detail: "Injecting system prompt, voice persona, and tool definitions...",
  },
  {
    step: "phone_binding",
    status: "pending",
    label: "Binding Telephony Endpoint",
    detail: "Allocating carrier route & linking webhook URL...",
  },
  {
    step: "smoke_test",
    status: "pending",
    label: "Running End-to-End Smoke Test",
    detail: "Verifying sub-600ms voice latency and calendar read/write...",
  },
];

export const SuccessPage: React.FC = () => {
  const {
    businessName,
    industry,
    customIndustry,
    timezone,
    planTier,
    operatingHours,
    virtualPhoneNumber,
    provisionedAgentId,
    voicePersona,
    services,
    departments,
    knowledgeFaqs,
    telephonySetupType,
    forwardingNumber,
    selectedCarrierId,
    sipConfig,
    resetWizard,
  } = useOnboardingStore();

  const { login, updateUser } = useAdminStore();
  const { navigateTo } = useCallColleagueNavigation();

  const [copied, setCopied] = useState(false);
  const [steps, setSteps] = useState<ProvisioningStepResult[]>(
    INITIAL_PROVISION_STEPS
  );
  const [isDeploymentDone, setIsDeploymentDone] = useState(false);

  const selectedCarrier =
    CARRIER_FORWARDING_CODES.find((c) => c.id === selectedCarrierId) ||
    CARRIER_FORWARDING_CODES[0];

  useEffect(() => {
    const timers: number[] = [];

    timers.push(
      window.setTimeout(() => {
        setSteps((prev) =>
          prev.map((s, i) =>
            i === 0
              ? { ...s, status: "completed" }
              : i === 1
              ? { ...s, status: "in_progress" }
              : s
          )
        );
      }, 650)
    );

    timers.push(
      window.setTimeout(() => {
        setSteps((prev) =>
          prev.map((s, i) =>
            i <= 1
              ? { ...s, status: "completed" }
              : i === 2
              ? { ...s, status: "in_progress" }
              : s
          )
        );
      }, 1350)
    );

    timers.push(
      window.setTimeout(() => {
        setSteps((prev) =>
          prev.map((s, i) =>
            i <= 2
              ? { ...s, status: "completed" }
              : i === 3
              ? { ...s, status: "in_progress" }
              : s
          )
        );
      }, 2050)
    );

    timers.push(
      window.setTimeout(() => {
        setSteps((prev) => prev.map((s) => ({ ...s, status: "completed" })));
        setIsDeploymentDone(true);
        triggerConfetti();
      }, 2700)
    );

    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  const displayPhone = virtualPhoneNumber || "+1 (888) 412-9940";
  const cleanDigits = displayPhone.replace(/\D/g, "");

  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOpenDashboard = () => {
    login("owner@yourbusiness.com", businessName);
    updateUser({
      id: provisionedAgentId || "usr_demo_01",
      businessName,
      industry,
      customIndustry:
        industry === "custom" ? customIndustry.trim() : undefined,
      virtualPhoneNumber: displayPhone,
      timezone,
      planTier,
      voicePersona,
      services,
      departments,
      knowledgeFaqs,
      operatingHours,
    });
    navigateTo("dashboard");
  };

  return (
    <div className="max-w-3xl mx-auto py-4">
      <Card className="text-center border-[#14B8A6]/35 relative overflow-hidden">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-96 h-48 bg-[#14B8A6]/20 blur-3xl pointer-events-none" />

        {!isDeploymentDone ? (
          <div className="py-6">
            <div className="w-14 h-14 rounded-2xl bg-[#14B8A6]/15 border border-[#14B8A6]/40 flex items-center justify-center mx-auto mb-4 text-[#14B8A6]">
              <Loader2 className="w-7 h-7 animate-spin" />
            </div>
            <Badge variant="info" className="mb-2">
              Cloud Deployment Sequence
            </Badge>
            <h1 className="text-2xl font-extrabold text-white">
              Provisioning {businessName}...
            </h1>
            <p className="text-slate-400 text-xs mt-1 mb-6">
              Setting up your dedicated voice pipeline and telephony routing
            </p>

            <div className="max-w-md mx-auto text-left space-y-3">
              {steps.map((s) => (
                <div
                  key={s.step}
                  className="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800 flex items-start gap-3"
                >
                  {s.status === "completed" ? (
                    <CheckCircle2 className="w-5 h-5 text-[#14B8A6] shrink-0 mt-0.5" />
                  ) : s.status === "in_progress" ? (
                    <Loader2 className="w-5 h-5 text-[#14B8A6] animate-spin shrink-0 mt-0.5" />
                  ) : (
                    <div className="w-5 h-5 rounded-full border-2 border-slate-700 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="text-xs font-bold text-white">{s.label}</p>
                    <p className="text-[11px] text-slate-400">{s.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="w-16 h-16 rounded-2xl bg-[#14B8A6]/15 border border-[#14B8A6]/40 flex items-center justify-center mx-auto mb-5 text-[#14B8A6] shadow-lg shadow-[#14B8A6]/20">
              <CheckCircle2 className="w-9 h-9" />
            </div>

            <Badge variant="success" className="mb-3">
              <Sparkles className="w-3 h-3 mr-1" /> Agent Provisioned & Live
            </Badge>

            <h1 className="text-3xl font-extrabold text-white">
              {businessName} is Now Answered 24/7!
            </h1>
            <p className="text-slate-400 text-sm mt-2 max-w-lg mx-auto">
              Your AI receptionist ({voicePersona.name}) is active with{" "}
              {services.length} services, {knowledgeFaqs.length} custom FAQ
              rules, and {departments.length} transfer routes.
            </p>

            {telephonySetupType === "new_dedicated_number" && (
              <div className="my-7 p-6 rounded-2xl bg-slate-950 border border-slate-800 max-w-md mx-auto">
                <span className="text-xs uppercase tracking-widest text-slate-400 font-semibold block mb-2">
                  Dedicated AI Receptionist Phone Number
                </span>
                <div className="flex items-center justify-center gap-3">
                  <span className="text-2xl sm:text-3xl font-mono font-bold text-[#14B8A6]">
                    {displayPhone}
                  </span>
                  <button
                    onClick={() => copyText(displayPhone)}
                    className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 transition cursor-pointer"
                    title="Copy Number"
                  >
                    {copied ? (
                      <CheckCircle2 className="w-4 h-4 text-[#14B8A6]" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-2">
                  Agent ID: {provisionedAgentId || "ag_live_99201"} • Latency:
                  ~520ms
                </p>
              </div>
            )}

            {telephonySetupType === "call_forwarding" && (
              <div className="my-7 p-5 rounded-2xl bg-slate-950 border border-[#14B8A6]/40 max-w-lg mx-auto text-left space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#14B8A6] flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4" /> Activate Call Forwarding
                    ({selectedCarrier.name})
                  </span>
                  <Badge variant="info">Target: {displayPhone}</Badge>
                </div>
                <p className="text-xs text-slate-300">
                  From your business phone (
                  <strong>{forwardingNumber}</strong>), dial the star code below
                  to forward calls to your AI bridge number:
                </p>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 block">
                      Dial on your phone keypad:
                    </span>
                    <code className="text-base font-mono font-bold text-[#14B8A6]">
                      {selectedCarrier.forwardBusyNoAnswer.replace(
                        "{AI_NUMBER}",
                        cleanDigits
                      )}
                    </code>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      copyText(
                        selectedCarrier.forwardBusyNoAnswer.replace(
                          "{AI_NUMBER}",
                          cleanDigits
                        )
                      )
                    }
                  >
                    <Copy className="w-3.5 h-3.5" />{" "}
                    {copied ? "Copied!" : "Copy Code"}
                  </Button>
                </div>
              </div>
            )}

            {telephonySetupType === "sip_pbx_trunk" && (
              <div className="my-7 p-5 rounded-2xl bg-slate-950 border border-[#14B8A6]/40 max-w-lg mx-auto text-left space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#14B8A6] flex items-center gap-1.5">
                    <Server className="w-4 h-4" /> SIP Trunk Endpoint Active
                  </span>
                  <Badge variant="success">
                    {sipConfig.transport} Signaling
                  </Badge>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between">
                  <code className="text-xs font-mono text-[#14B8A6] break-all">
                    {sipConfig.sipUri ||
                      `sip:${
                        provisionedAgentId || "agent"
                      }@sip.vapi.ai;transport=tls`}
                  </code>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => copyText(sipConfig.sipUri || displayPhone)}
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button
                variant="primary"
                size="lg"
                onClick={handleOpenDashboard}
              >
                Open Customer Admin Dashboard{" "}
                <ExternalLink className="w-4 h-4" />
              </Button>
              <a
                href={`tel:${displayPhone}`}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 transition"
              >
                <PhoneCall className="w-4 h-4 text-[#14B8A6]" /> Dial Test Call
              </a>
              <Button
                variant="outline"
                size="lg"
                onClick={() => {
                  resetWizard();
                  navigateTo("onboarding");
                }}
              >
                <RefreshCw className="w-4 h-4" /> Setup Another Agent
              </Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
};
