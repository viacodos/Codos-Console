"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { loadCallColleagueDraft, type CallColleagueDraft } from "@/lib/serviceOnboarding";
import { Sparkles, Check, HelpCircle, Calendar, Phone, ArrowLeft, Lock, RotateCcw } from "lucide-react";
import { useOnboardingStore, useCallColleagueNavigation } from "./CallColleagueContext";
import { Button, Badge, Modal, cn } from "./ui";
import { Step1BusinessInfo } from "./BusinessSetup";
export { Step1BusinessInfo };
import { Step2Services } from "./ServiceSetup";
export { Step2Services };
import { Step3Routing, Step4KnowledgeFAQ, Step5VoiceAndTest, Step6CalendarAndPhone } from "./VoiceSetup";
export { Step3Routing, Step4KnowledgeFAQ, Step5VoiceAndTest, Step6CalendarAndPhone };
import { SuccessPage } from "./SetupSuccess";
export { SuccessPage };

const STEPS = [
  { id: 1, title: "Identity", subtitle: "Hours & Preset" },
  { id: 2, title: "Services", subtitle: "Pricing & Staff" },
  { id: 3, title: "Routing", subtitle: "Call Transfers" },
  { id: 4, title: "Knowledge", subtitle: "FAQs & Policies" },
  { id: 5, title: "Voice Test", subtitle: "Live Sandbox" },
  { id: 6, title: "Deploy", subtitle: "Calendar & Phone" },
];

export const StepIndicator: React.FC = () => {
  const {
    currentStep,
    maxUnlockedStep,
    businessName,
    industry,
    customIndustry,
    services,
    setStep,
  } = useOnboardingStore();

  return (
    <div className="cc-steps w-full py-5">
      <p className="mb-3 text-sm font-semibold sm:hidden">Step {currentStep} of {STEPS.length} / {STEPS[currentStep - 1]?.title}</p>
      <div className="flex items-center justify-between relative">
        <div className="absolute left-0 top-5 w-full h-0.5 bg-slate-800 -z-10" />
        <div
          className="absolute left-0 top-5 h-0.5 bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] -z-10 transition-all duration-500"
          style={{
            width: `${((currentStep - 1) / (STEPS.length - 1)) * 100}%`,
          }}
        />

        {STEPS.map((step) => {
          const isStep1Invalid =
            !businessName.trim() ||
            (industry === "custom" && !customIndustry.trim());
          const isBlockedByValidation =
            (step.id > 1 && isStep1Invalid) ||
            (step.id > 2 && services.length === 0);
          const isUnlocked =
            step.id <= maxUnlockedStep && !isBlockedByValidation;
          const isCurrent = currentStep === step.id;
          const isCompleted =
            !isCurrent && isUnlocked && step.id < maxUnlockedStep;
          const isUnlockedAhead =
            !isCurrent && isUnlocked && step.id === maxUnlockedStep;

          return (
            <button
              key={step.id}
              type="button"
              disabled={!isUnlocked}
              aria-current={isCurrent ? "step" : undefined}
              aria-disabled={!isUnlocked}
              onClick={() => {
                if (isUnlocked) setStep(step.id);
              }}
              title={
                isUnlocked
                  ? `Go to Step ${step.id}: ${step.title}`
                  : isBlockedByValidation
                  ? "Complete required fields on earlier steps first"
                  : `Complete Step ${Math.min(currentStep, maxUnlockedStep)} to unlock ${step.title}`
              }
              className={cn(
                "group flex flex-col items-center focus:outline-none transition-opacity",
                isUnlocked
                  ? "cursor-pointer"
                  : "cursor-not-allowed opacity-55"
              )}
            >
              <div
                className={cn(
                  "w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm transition-all duration-300 border-2",
                  isCompleted &&
                    "bg-[#14B8A6] border-[#14B8A6] text-[#0F172A] shadow-lg shadow-[#14B8A6]/30",
                  isCurrent &&
                    "bg-slate-900 border-[#14B8A6] text-[#14B8A6] ring-4 ring-[#14B8A6]/20 scale-110",
                  isUnlockedAhead &&
                    "bg-slate-900 border-[#14B8A6]/60 text-[#14B8A6] group-hover:border-[#14B8A6]",
                  !isUnlocked &&
                    "bg-slate-900 border-slate-800 text-slate-600"
                )}
              >
                {isCompleted ? (
                  <Check className="w-5 h-5 stroke-[2.5]" />
                ) : isUnlocked ? (
                  step.id
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
              </div>
              <div className="mt-2.5 text-center">
                <p
                  className={cn(
                    "text-xs font-semibold tracking-wide transition-colors",
                    isCurrent
                      ? "text-[#14B8A6]"
                      : isCompleted || isUnlockedAhead
                      ? "text-slate-300"
                      : "text-slate-500"
                  )}
                >
                  {step.title}
                </p>
                <p className="text-[10px] text-slate-500 hidden sm:block">
                  {step.subtitle}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const OnboardingStudio: React.FC = () => {
  const { user: authUser, isAuthenticated, dashboard, request } = useAuth();
  const { currentStep, businessName, hydrateDraft, resetWizard } =
    useOnboardingStore();
  const { activeView, navigateTo } = useCallColleagueNavigation();
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [savedDraft, setSavedDraft] = useState<CallColleagueDraft | null>(null);
  const [draftDismissed, setDraftDismissed] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    loadCallColleagueDraft(request)
      .then((draft) => {
        if (active && draft?.configuration) {
          setSavedDraft(draft);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated, request]);

  const draftBusinessName =
    typeof savedDraft?.configuration?.businessName === "string"
      ? savedDraft.configuration.businessName.trim()
      : "";
  const isDraftActiveReady = Boolean(
    authUser?.role === "admin" ||
      dashboard?.services?.call_colleague?.status === "active"
  );

  if (activeView === "success") {
    return <SuccessPage />;
  }

  const progressPercent = Math.round((currentStep / 6) * 100);

  const renderStep = () => {
    switch (currentStep) {
      case 1:
        return <Step1BusinessInfo />;
      case 2:
        return <Step2Services />;
      case 3:
        return <Step3Routing />;
      case 4:
        return <Step4KnowledgeFAQ />;
      case 5:
        return <Step5VoiceAndTest />;
      case 6:
        return <Step6CalendarAndPhone />;
      default:
        return <Step1BusinessInfo />;
    }
  };

  return (
    <div className="space-y-4">
      {/* Studio Sub-Header */}
      <div className="cc-card flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigateTo("dashboard")}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#14B8A6] hover:text-white px-3 py-2 rounded-xl bg-[#14B8A6]/12 hover:bg-[#14B8A6]/25 border border-[#14B8A6]/35 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Portal</span>
          </button>
          <h2 className="hidden sm:block font-semibold text-base">Agent setup</h2>
        </div>

        <div className="hidden md:flex items-center gap-3 bg-slate-950/80 border border-slate-800/80 px-3.5 py-1.5 rounded-full">
          <span className="text-xs font-medium text-slate-400">
            Step <strong className="text-white">{currentStep}</strong> of 6
          </span>
          <div className="w-24 h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <span className="text-[11px] font-bold text-[#14B8A6]">
            {progressPercent}%
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            aria-label="Setup help"
            onClick={() => setShowHelpModal(true)}
            className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-white px-2.5 py-1.5 rounded-lg hover:bg-slate-800/70 transition cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5 text-[#14B8A6]" />
            <span className="hidden sm:inline">Setup Help</span>
          </button>

          <button
            onClick={() => setShowResetModal(true)}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-rose-400 px-2.5 py-1.5 rounded-lg hover:bg-slate-800/70 transition cursor-pointer"
            title="Reset Wizard"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      <StepIndicator />

      {isAuthenticated &&
        savedDraft &&
        !draftDismissed &&
        !businessName.trim() &&
        draftBusinessName && (
          <div className="p-4 rounded-2xl border border-[#14B8A6]/35 bg-[#14B8A6]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-slate-200">
              <Sparkles className="w-4 h-4 text-[#14B8A6] shrink-0 mt-0.5" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-white">
                    Saved Setup Draft: {draftBusinessName}
                  </strong>
                  <Badge variant={isDraftActiveReady ? "success" : "warning"}>
                    {isDraftActiveReady
                      ? "Active — Ready to Deploy"
                      : "Pending Billing"}
                  </Badge>
                </div>
                <p className="text-slate-300 mt-0.5">
                  Restore your saved services, FAQ rules, voice persona, and
                  telephony choices directly to Step 6.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() => {
                  hydrateDraft(savedDraft.configuration, 6);
                  setDraftDismissed(true);
                }}
              >
                Resume Setup (Step 6)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setDraftDismissed(true)}
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}

      <div className="mt-2">{renderStep()}</div>

      <Modal
        isOpen={showHelpModal}
        onClose={() => setShowHelpModal(false)}
        title="How CallColleague AI Setup Works"
      >
        <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
          <p>
            <strong className="text-white">
              1. Pick an Industry Template:
            </strong>{" "}
            Start with pre-built services, staff assignments, and FAQs tailored
            for Salons, Clinics, Travel Agencies, or Law Firms.
          </p>
          <p>
            <strong className="text-white">
              2. Customize Services & Call Transfers:
            </strong>{" "}
            Add your exact pricing and phone numbers for human handoff when
            callers have urgent requests.
          </p>
          <p>
            <strong className="text-white">3. Test Live in Browser:</strong> In
            Step 5, speak directly to your AI receptionist using your computer
            microphone before paying a cent.
          </p>
          <p>
            <strong className="text-white">
              4. Instant Phone Number or Call Forwarding:
            </strong>{" "}
            In Step 6, get a dedicated phone number or forward your existing
            mobile/landline number.
          </p>
          <div className="pt-3 flex justify-end">
            <Button size="sm" onClick={() => setShowHelpModal(false)}>
              Got it, let&apos;s build
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={showResetModal}
        onClose={() => setShowResetModal(false)}
        title="Reset Configuration?"
      >
        <p className="text-xs text-slate-300 mb-5">
          This will restore default industry templates and return you to Step 1.
          Are you sure you want to reset your progress?
        </p>
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowResetModal(false)}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              resetWizard();
              setShowResetModal(false);
            }}
          >
            Yes, Reset Wizard
          </Button>
        </div>
      </Modal>
    </div>
  );
};
