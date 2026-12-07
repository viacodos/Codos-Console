"use client";

import React, { useState, useEffect } from "react";
import {
  Building2,
  Clock,
  Globe,
  Sparkles,
  Check,
  Wand2,
  Briefcase,
  Plus,
  Trash2,
  DollarSign,
  User,
  PhoneForwarded,
  ShieldAlert,
  BookOpen,
  Tag,
  HelpCircle,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Volume2,
  Radio,
  Calendar,
  Phone,
  CheckCircle2,
  ShieldCheck,
  ArrowRight,
  Lock,
  Smartphone,
  Server,
  Copy,
  KeyRound,
  AlertCircle,
  CreditCard,
  Loader2,
  RefreshCw,
  ExternalLink,
  RotateCcw,
  LayoutDashboard,
  Play,
  Square,
  Search,
  Scissors,
  Stethoscope,
  Plane,
  Scale,
} from "lucide-react";
import {
  useOnboardingStore,
  useAdminStore,
  useCallColleagueNavigation,
} from "./CallColleagueContext";
import {
  INDUSTRY_TEMPLATES,
  LLM_MODELS,
  VOICE_PERSONAS,
  CARRIER_FORWARDING_CODES,
} from "./industryTemplates";
import {
  AvailablePhoneNumber,
  BillingCycle,
  IndustryType,
  KnowledgeFAQ,
  PhoneCountry,
  PhoneNumberType,
  PlanTier,
  TelephonySetupType,
} from "./types";
import {
  Card,
  Button,
  Badge,
  Input,
  Select,
  Modal,
  AudioVisualizerOrb,
  cn,
  triggerConfetti,
} from "./ui";
import {
  useVapiWeb,
  api,
  ProvisioningStepResult,
  speakWithPersona,
  stopPersonaSpeech,
} from "./hooks";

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
    <div className="w-full py-5">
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

const TIMEZONES = [
  { value: "Asia/Colombo", label: "Asia/Colombo (GMT+5:30)" },
  { value: "America/New_York", label: "Eastern Time - US & Canada (EST/EDT)" },
  { value: "America/Chicago", label: "Central Time - US & Canada (CST/CDT)" },
  {
    value: "America/Los_Angeles",
    label: "Pacific Time - US & Canada (PST/PDT)",
  },
  { value: "Europe/London", label: "London, UK (GMT/BST)" },
  { value: "Europe/Paris", label: "Central European Time (CET)" },
  { value: "Asia/Dubai", label: "Dubai, UAE (GST)" },
  { value: "Asia/Singapore", label: "Singapore (SGT)" },
  { value: "Australia/Sydney", label: "Sydney, Australia (AEST)" },
];

const INDUSTRY_ICON_MAP: Record<IndustryType, React.ElementType> = {
  salon: Scissors,
  clinic: Stethoscope,
  travel: Plane,
  legal: Scale,
  custom: Building2,
};

const CUSTOM_INDUSTRY_OPTIONS: string[] = [
  "Real Estate & Property Management",
  "Restaurant, Cafe & Hospitality",
  "Auto Repair & Detailing",
  "Plumbing, HVAC & Home Services",
  "Fitness Studio, Gym & Wellness",
  "Accounting, Tax & Financial Services",
  "Veterinary & Pet Care",
  "E-Commerce & Retail Store",
  "IT Services & Software Agency",
  "Education, Tutoring & Coaching",
  "Event Planning & Photography",
  "Logistics, Moving & Delivery",
  "Insurance Agency",
];

export const Step1BusinessInfo: React.FC = () => {
  const {
    businessName,
    industry,
    customIndustry,
    timezone,
    operatingHours,
    setBusinessInfo,
    applyIndustryTemplate,
    updateOperatingHour,
    nextStep,
  } = useOnboardingStore();

  const [isOtherIndustry, setIsOtherIndustry] = useState<boolean>(
    () =>
      Boolean(customIndustry) &&
      !CUSTOM_INDUSTRY_OPTIONS.includes(customIndustry)
  );
  const customDropdownValue = isOtherIndustry
    ? "__other__"
    : CUSTOM_INDUSTRY_OPTIONS.includes(customIndustry)
    ? customIndustry
    : "";

  const applyHoursPreset = (
    preset: "standard" | "extended" | "weekdays_only"
  ) => {
    operatingHours.forEach((item) => {
      if (preset === "standard") {
        const isClosed = item.day === "Sunday";
        updateOperatingHour(item.day, {
          openTime: "09:00",
          closeTime: "17:00",
          isClosed,
        });
      } else if (preset === "extended") {
        updateOperatingHour(item.day, {
          openTime: "09:00",
          closeTime: "20:00",
          isClosed: false,
        });
      } else if (preset === "weekdays_only") {
        const isWeekend = item.day === "Saturday" || item.day === "Sunday";
        updateOperatingHour(item.day, {
          openTime: "09:00",
          closeTime: "18:00",
          isClosed: isWeekend,
        });
      }
    });
  };

  const detectLocalTimezone = () => {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (TIMEZONES.some((t) => t.value === detected)) {
        setBusinessInfo({ timezone: detected });
      }
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex items-start justify-between mb-6">
          <div>
            <Badge variant="info" className="mb-2">
              <Sparkles className="w-3 h-3 mr-1" /> Step 1 of 6
            </Badge>
            <h2 className="text-2xl font-bold text-white">
              Select Industry Template & Identity
            </h2>
            <p className="text-slate-400 text-sm mt-1">
              Choose an industry preset to auto-populate realistic services,
              transfer rules, and FAQs.
            </p>
          </div>
        </div>

        <div className="mb-6">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 block mb-3">
            1-Click Industry Starter Presets (Pre-fills Services, Voice & FAQs)
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {(Object.keys(INDUSTRY_TEMPLATES) as IndustryType[]).map((key) => {
                const template = INDUSTRY_TEMPLATES[key];
                const isSelected = industry === key;
                const IndustryIcon = INDUSTRY_ICON_MAP[key] || Building2;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      if (key !== "custom") setIsOtherIndustry(false);
                      applyIndustryTemplate(key);
                    }}
                    className={cn(
                      "p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between",
                      isSelected
                        ? "bg-[#14B8A6]/15 border-[#14B8A6] shadow-lg shadow-[#14B8A6]/10"
                        : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                    )}
                  >
                    <div>
                      <div
                        className={cn(
                          "w-9 h-9 rounded-lg flex items-center justify-center mb-3 border transition-colors",
                          isSelected
                            ? "bg-[#14B8A6]/20 border-[#14B8A6]/50 text-[#14B8A6]"
                            : "bg-slate-900 border-slate-800 text-slate-400"
                        )}
                      >
                        <IndustryIcon className="w-4 h-4" />
                      </div>
                      <p className="font-semibold text-white text-sm">
                        {template.label}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-[11px] text-slate-400">
                        {template.defaultServices.length} Services •{" "}
                        {template.defaultFaqs.length} FAQs
                      </span>
                      {isSelected && (
                        <Check className="w-4 h-4 text-[#14B8A6]" />
                      )}
                    </div>
                  </button>
                );
              })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-slate-800/80">
          <Input
            label="Business Name"
            placeholder="e.g., Luxe Hair & Color Lounge"
            value={businessName}
            onChange={(e) => setBusinessInfo({ businessName: e.target.value })}
            icon={<Building2 className="w-4 h-4" />}
            required
          />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                Operating Timezone
              </label>
              <button
                type="button"
                onClick={detectLocalTimezone}
                className="text-[11px] text-[#14B8A6] hover:text-[#2DD4BF] flex items-center gap-1 cursor-pointer"
              >
                <Globe className="w-3 h-3" /> Auto-detect
              </button>
            </div>
            <Select
              options={TIMEZONES}
              value={timezone}
              onChange={(e) => setBusinessInfo({ timezone: e.target.value })}
            />
          </div>
        </div>

        {industry === "custom" && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-5">
            <Select
              label="Your Business Type / Industry"
              value={customDropdownValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "__other__") {
                  setIsOtherIndustry(true);
                  if (CUSTOM_INDUSTRY_OPTIONS.includes(customIndustry)) {
                    setBusinessInfo({ customIndustry: "" });
                  }
                } else {
                  setIsOtherIndustry(false);
                  setBusinessInfo({ customIndustry: val });
                }
              }}
              options={[
                { value: "", label: "Select your business type..." },
                ...CUSTOM_INDUSTRY_OPTIONS.map((v) => ({ value: v, label: v })),
                { value: "__other__", label: "Other (Specify my own)" },
              ]}
            />

            {isOtherIndustry && (
              <Input
                label="Specify Your Business Type"
                placeholder="e.g., Solar Installation, Boat Charter"
                value={customIndustry}
                onChange={(e) =>
                  setBusinessInfo({ customIndustry: e.target.value })
                }
                icon={<Briefcase className="w-4 h-4" />}
                required
              />
            )}
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#14B8A6]/15 text-[#14B8A6]">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-white">
                Weekly Schedule & Closed Days
              </h3>
              <p className="text-xs text-slate-400">
                Your AI colleague only books appointments during open hours.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs text-slate-500 mr-1 flex items-center gap-1">
              <Wand2 className="w-3 h-3 text-[#14B8A6]" /> Quick Fill:
            </span>
            <button
              type="button"
              onClick={() => applyHoursPreset("standard")}
              className="px-2.5 py-1 rounded-md text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
            >
              9–5 Standard
            </button>
            <button
              type="button"
              onClick={() => applyHoursPreset("extended")}
              className="px-2.5 py-1 rounded-md text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
            >
              Extended (9–8)
            </button>
            <button
              type="button"
              onClick={() => applyHoursPreset("weekdays_only")}
              className="px-2.5 py-1 rounded-md text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
            >
              Mon–Fri Only
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-800/70">
          {operatingHours.map((item) => (
            <div
              key={item.day}
              className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 w-40">
                <input
                  type="checkbox"
                  checked={!item.isClosed}
                  onChange={(e) =>
                    updateOperatingHour(item.day, {
                      isClosed: !e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded border-slate-700 bg-slate-900 accent-[#14B8A6] cursor-pointer"
                />
                <span
                  className={
                    item.isClosed
                      ? "text-slate-500 line-through text-sm"
                      : "text-slate-200 font-medium text-sm"
                  }
                >
                  {item.day}
                </span>
              </div>

              {item.isClosed ? (
                <Badge variant="default" className="w-fit">
                  Closed All Day
                </Badge>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={item.openTime}
                    onChange={(e) =>
                      updateOperatingHour(item.day, {
                        openTime: e.target.value,
                      })
                    }
                    className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white focus:border-[#14B8A6] focus:outline-none"
                  />
                  <span className="text-slate-500 text-xs">to</span>
                  <input
                    type="time"
                    value={item.closeTime}
                    onChange={(e) =>
                      updateOperatingHour(item.day, {
                        closeTime: e.target.value,
                      })
                    }
                    className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white focus:border-[#14B8A6] focus:outline-none"
                  />
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="mt-6 flex justify-end">
          <Button
            size="lg"
            onClick={nextStep}
            disabled={
              !businessName.trim() ||
              (industry === "custom" && !customIndustry.trim())
            }
          >
            Continue to Services & Staff →
          </Button>
        </div>
      </Card>
    </div>
  );
};

export const Step2Services: React.FC = () => {
  const { services, addService, removeService, nextStep, prevStep } =
    useOnboardingStore();

  const [name, setName] = useState("");
  const [staffMember, setStaffMember] = useState("");
  const [price, setPrice] = useState("");
  const [duration, setDuration] = useState("45");
  const [description, setDescription] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !price) return;

    addService({
      id: `srv_${Date.now()}`,
      name: name.trim(),
      staffMember: staffMember.trim() || "Any Available Specialist",
      price: Number(price),
      durationMinutes: Number(duration),
      description:
        description.trim() || "Standard booking service handled by AI.",
    });

    setName("");
    setStaffMember("");
    setPrice("");
    setDescription("");
    setShowAddForm(false);
  };

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <Badge variant="info" className="mb-2">
              Step 2 of 6
            </Badge>
            <h2 className="text-2xl font-bold text-white">
              Services, Pricing & Staff Assignment
            </h2>
            <p className="text-slate-400 text-sm mt-1">
              Your AI colleague quotes these exact prices, durations, and
              assigned specialists when callers ask.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowAddForm(!showAddForm)}
          >
            <Plus className="w-4 h-4" />{" "}
            {showAddForm ? "Close Form" : "Add Custom Service"}
          </Button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAdd}
            className="p-5 rounded-xl bg-[#14B8A6]/10 border border-[#14B8A6]/30 space-y-4 mb-6"
          >
            <h3 className="text-sm font-semibold text-[#14B8A6] flex items-center gap-2">
              <Plus className="w-4 h-4" /> Add Service to AI Catalog
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="md:col-span-2">
                <Input
                  label="Service Name"
                  placeholder="e.g., Root Touch-Up & Blowdry"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <Input
                label="Assigned Staff / Specialist"
                placeholder="e.g., Elena (Senior Stylist)"
                value={staffMember}
                onChange={(e) => setStaffMember(e.target.value)}
                icon={<User className="w-4 h-4" />}
              />
              <Input
                label="Price (USD)"
                type="number"
                placeholder="85"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                icon={<DollarSign className="w-4 h-4" />}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <Select
                label="Duration"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                options={[
                  { value: "15", label: "15 Minutes" },
                  { value: "30", label: "30 Minutes" },
                  { value: "45", label: "45 Minutes" },
                  { value: "60", label: "1 Hour" },
                  { value: "90", label: "1.5 Hours" },
                  { value: "120", label: "2 Hours" },
                ]}
              />
              <div className="md:col-span-2">
                <Input
                  label="Spoken Context for AI (What's included?)"
                  placeholder="e.g., Includes wash, scalp massage, and blowdry"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" className="w-full">
                <Plus className="w-4 h-4" /> Save Service
              </Button>
            </div>
          </form>
        )}

        <div className="space-y-3">
          {services.map((srv) => (
            <div
              key={srv.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 hover:border-[#14B8A6]/40 transition gap-3"
            >
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-lg bg-[#14B8A6]/15 text-[#14B8A6] mt-0.5">
                  <Briefcase className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-semibold text-white text-sm">
                      {srv.name}
                    </h4>
                    <Badge variant="success">${srv.price}</Badge>
                    <Badge variant="default">
                      <Clock className="w-3 h-3 mr-1" /> {srv.durationMinutes}m
                    </Badge>
                    {srv.staffMember && (
                      <Badge variant="info">
                        <User className="w-3 h-3 mr-1" /> {srv.staffMember}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {srv.description}
                  </p>
                </div>
              </div>

              <button
                onClick={() => removeService(srv.id)}
                className="p-2 text-slate-500 hover:text-rose-400 transition cursor-pointer self-end sm:self-center"
                title="Remove Service"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="mt-8 flex justify-between">
          <Button variant="outline" onClick={prevStep}>
            ← Back
          </Button>
          <Button onClick={nextStep} disabled={services.length === 0}>
            Continue to Call Routing →
          </Button>
        </div>
      </Card>
    </div>
  );
};

function phonesCollide(a?: string | null, b?: string | null): boolean {
  const digitsA = (a || "").replace(/\D/g, "");
  const digitsB = (b || "").replace(/\D/g, "");
  if (digitsA.length < 7 || digitsB.length < 7) return false;
  if (digitsA === digitsB) return true;
  const tailLen = Math.min(9, digitsA.length, digitsB.length);
  return digitsA.slice(-tailLen) === digitsB.slice(-tailLen);
}

const COUNTRY_DIAL_PREFIX: Record<PhoneCountry, string> = {
  US: "+1",
  GB: "+44",
  AU: "+61",
};

function inferPhoneDialPrefix(phone: string, timezone?: string): string | null {
  const trimmed = (phone || "").trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits || digits.length < 7) return null;

  if (trimmed.startsWith("+")) {
    for (const prefix of ["+44", "+61", "+1"]) {
      if (`+${digits}`.startsWith(prefix)) return prefix;
    }
    const intlMatch = `+${digits}`.match(/^(\+\d{2,3})/);
    return intlMatch ? intlMatch[1] : null;
  }

  if (digits.startsWith("0")) {
    if (digits.length === 10 && timezone === "Asia/Colombo") return "+94";
    if ((digits.length === 10 || digits.length === 11) && timezone === "Europe/London") {
      return "+44";
    }
    return "+1";
  }

  if (digits.length === 10 || (digits.length === 11 && digits.startsWith("1"))) {
    return "+1";
  }
  return null;
}

function isCrossCountryTransfer(
  deptPhone: string,
  phoneCountry: PhoneCountry,
  timezone?: string
): boolean {
  const targetPrefix = inferPhoneDialPrefix(deptPhone, timezone);
  if (!targetPrefix) return false;
  return targetPrefix !== COUNTRY_DIAL_PREFIX[phoneCountry];
}

export const Step3Routing: React.FC = () => {
  const {
    departments,
    forwardingNumber,
    selectedPhoneNumber,
    virtualPhoneNumber,
    phoneCountry,
    timezone,
    telephonySetupType,
    addDepartment,
    updateDepartment,
    removeDepartment,
    nextStep,
    prevStep,
  } = useOnboardingStore();

  const [name, setName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [description, setDescription] = useState("");
  const [keypadDigit, setKeypadDigit] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);

  const dtmfOptions = [
    { value: "", label: "Voice Only (No Key)" },
    { value: "1", label: "Press 1" },
    { value: "2", label: "Press 2" },
    { value: "3", label: "Press 3" },
    { value: "4", label: "Press 4" },
    { value: "5", label: "Press 5" },
    { value: "6", label: "Press 6" },
    { value: "7", label: "Press 7" },
    { value: "8", label: "Press 8" },
    { value: "9", label: "Press 9" },
    { value: "0", label: "Press 0 (Operator)" },
  ];

  const handleToggleAddForm = () => {
    if (!showAddForm) {
      const used = new Set(
        departments.map((d) => (d.keypadDigit || "").trim()).filter(Boolean)
      );
      const nextFree =
        ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].find(
          (k) => !used.has(k)
        ) || "";
      setKeypadDigit(nextFree);
    }
    setShowAddForm(!showAddForm);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phoneNumber.trim()) return;

    addDepartment({
      id: `dept_${Date.now()}`,
      name: name.trim(),
      phoneNumber: phoneNumber.trim(),
      description:
        description.trim() ||
        "Transfer when caller requests this specific department.",
      keypadDigit: keypadDigit.trim() || undefined,
    });

    setName("");
    setPhoneNumber("");
    setDescription("");
    setKeypadDigit("");
    setShowAddForm(false);
  };

  const activeKeypadDepts = departments.filter((d) =>
    Boolean((d.keypadDigit || "").trim())
  );

  const draftCollidesWithForwarding =
    phonesCollide(phoneNumber, forwardingNumber) ||
    phonesCollide(phoneNumber, selectedPhoneNumber) ||
    phonesCollide(phoneNumber, virtualPhoneNumber);

  const loopingDepts = departments.filter(
    (d) =>
      phonesCollide(d.phoneNumber, forwardingNumber) ||
      phonesCollide(d.phoneNumber, selectedPhoneNumber) ||
      phonesCollide(d.phoneNumber, virtualPhoneNumber)
  );

  const allowIntlTransfers = telephonySetupType === "sip_pbx_trunk";
  const draftIsCrossCountry =
    !allowIntlTransfers &&
    isCrossCountryTransfer(phoneNumber, phoneCountry, timezone);
  const crossCountryDepts = allowIntlTransfers
    ? []
    : departments.filter((d) =>
        isCrossCountryTransfer(d.phoneNumber, phoneCountry, timezone)
      );

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <Badge variant="info" className="mb-2">
              Step 3 of 6
            </Badge>
            <h2 className="text-2xl font-bold text-white">
              Intelligent Call Transfer & DTMF Keypad Routing
            </h2>
            <p className="text-slate-400 text-sm mt-1">
              Define when the AI should warm-transfer a caller by voice intent
              or instant keypad press (&ldquo;Press 1 for Sales, Press 2 for
              Support&rdquo;).
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={handleToggleAddForm}>
            <Plus className="w-4 h-4" />{" "}
            {showAddForm ? "Close Form" : "Add Transfer Line"}
          </Button>
        </div>

        {activeKeypadDepts.length > 0 && (
          <div className="mb-6 p-3.5 rounded-xl bg-[#14B8A6]/10 border border-[#14B8A6]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-200">
              <span className="font-bold text-[#14B8A6] uppercase tracking-wider mr-2">
                Live DTMF Keypad Menu Enabled:
              </span>
              {activeKeypadDepts.map((d, idx) => (
                <span key={d.id} className="inline-flex items-center">
                  {idx > 0 && <span className="mx-2 text-slate-600">•</span>}
                  <strong className="text-white">
                    Press {d.keypadDigit}
                  </strong>{" "}
                  <span className="text-slate-400 ml-1">for {d.name}</span>
                </span>
              ))}
            </div>
            <Badge variant="success">Vapi DTMF Active</Badge>
          </div>
        )}

        {loopingDepts.length > 0 && (
          <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/35 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-200 leading-relaxed">
              <strong className="text-white block mb-0.5">
                Call-Forwarding Loop Guard Triggered:
              </strong>
              Department{" "}
              {loopingDepts.map((d) => `"${d.name}" (${d.phoneNumber})`).join(", ")}{" "}
              uses the same phone number as your AI or Forwarded Office Line. If
              your office line forwards all calls to the AI, transferring back to
              that same number will loop back to the AI. Use a staff member&apos;s
              direct mobile or secondary extension instead.
            </div>
          </div>
        )}

        {crossCountryDepts.length > 0 && (
          <div className="mb-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-200 leading-relaxed">
              <strong className="text-white block mb-0.5">
                Same-Country Transfer Cost Guardrail ({phoneCountry}{" "}
                {COUNTRY_DIAL_PREFIX[phoneCountry]} Line):
              </strong>
              {crossCountryDepts
                .map((d) => `"${d.name}" (${d.phoneNumber})`)
                .join(", ")}{" "}
              appears to be in a different country than your selected AI phone line.
              On managed plans, warm transfers are restricted to domestic numbers
              to prevent unexpected international carrier rates. Use a{" "}
              {COUNTRY_DIAL_PREFIX[phoneCountry]} staff number or connect{" "}
              <strong>Bring Your Own Twilio</strong> / <strong>SIP Trunk</strong>{" "}
              in Step 6 to enable international transfers.
            </div>
          </div>
        )}

        {showAddForm && (
          <form
            onSubmit={handleAdd}
            className="p-5 rounded-xl bg-[#14B8A6]/10 border border-[#14B8A6]/30 space-y-4 mb-6"
          >
            <h3 className="text-sm font-semibold text-[#14B8A6] flex items-center gap-2">
              <PhoneForwarded className="w-4 h-4" /> Add Department Transfer
              Destination
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Input
                label="Department or Person Name"
                placeholder="e.g., Billing & Insurance Desk"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Input
                label="Target Phone Number (E.164 or Local)"
                placeholder="e.g., +1 (555) 390-1122"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
              />
              <Select
                label="DTMF Keypad Shortcut (Optional)"
                value={keypadDigit}
                onChange={(e) => setKeypadDigit(e.target.value)}
                options={dtmfOptions}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <div className="md:col-span-3">
                <Input
                  label="Routing Condition (When should the AI transfer here?)"
                  placeholder="e.g., Transfer when caller has an urgent complaint or asks for a manager"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" className="w-full">
                <Plus className="w-4 h-4" /> Save Route
              </Button>
            </div>
            {draftCollidesWithForwarding && (
              <p className="text-xs text-amber-300 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                This number matches your forwarded office number or AI number —
                use a direct staff mobile or secondary line to avoid a
                forwarding loop.
              </p>
            )}
            {draftIsCrossCountry && (
              <p className="text-xs text-amber-300 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                International transfer target detected outside {phoneCountry} (
                {COUNTRY_DIAL_PREFIX[phoneCountry]}). Managed lines skip
                cross-country transfers unless you connect BYO Twilio or a SIP
                trunk in Step 6.
              </p>
            )}
          </form>
        )}

        <div className="space-y-3">
          {departments.map((dept) => (
            <div
              key={dept.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-slate-950/60 border border-slate-800/80"
            >
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-lg bg-[#14B8A6]/15 text-[#14B8A6] mt-0.5">
                  <PhoneForwarded className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-semibold text-white text-sm">
                      {dept.name}
                    </h4>
                    <Badge variant="info">{dept.phoneNumber}</Badge>
                    {dept.keypadDigit && (
                      <Badge variant="warning">Press {dept.keypadDigit}</Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    <span className="text-slate-500 font-medium">Trigger:</span>{" "}
                    {dept.description}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-center">
                <Select
                  size="sm"
                  aria-label={`Keypad key for ${dept.name}`}
                  value={dept.keypadDigit || ""}
                  onChange={(e) =>
                    updateDepartment(dept.id, {
                      keypadDigit: e.target.value || undefined,
                    })
                  }
                  options={dtmfOptions}
                  className="w-44"
                />
                <button
                  onClick={() => removeDepartment(dept.id)}
                  className="p-2 text-slate-500 hover:text-rose-400 transition cursor-pointer"
                  title="Remove Department"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 p-4 rounded-xl bg-amber-500/5 border border-amber-500/20 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-200/80 leading-relaxed">
            <strong>Warm Transfer & Loop-Prevention Rule:</strong> Enter direct
            staff mobile numbers or internal desk extensions here. If you plan
            to forward your main office phone number to the AI in Step 6,{" "}
            <strong>do not</strong> enter that same forwarded office number as a
            transfer target (otherwise the carrier will bounce transferred calls
            back to the AI).
          </p>
        </div>

        <div className="mt-8 flex justify-between">
          <Button variant="outline" onClick={prevStep}>
            ← Back
          </Button>
          <Button onClick={nextStep}>Continue to Knowledge & FAQs →</Button>
        </div>
      </Card>
    </div>
  );
};

export const Step4KnowledgeFAQ: React.FC = () => {
  const { knowledgeFaqs, addFaq, removeFaq, nextStep, prevStep } =
    useOnboardingStore();

  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [category, setCategory] =
    useState<KnowledgeFAQ["category"]>("policy");
  const [activeFilter, setActiveFilter] = useState<string>("all");
  const [showAddForm, setShowAddForm] = useState(false);

  const handleAddFaq = (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !answer.trim()) return;

    addFaq({
      id: `faq_${Date.now()}`,
      question: question.trim(),
      answer: answer.trim(),
      category,
    });

    setQuestion("");
    setAnswer("");
    setShowAddForm(false);
  };

  const filteredFaqs =
    activeFilter === "all"
      ? knowledgeFaqs
      : knowledgeFaqs.filter((f) => f.category === activeFilter);

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <Badge variant="info" className="mb-2">
              Step 4 of 6
            </Badge>
            <h2 className="text-2xl font-bold text-white">
              Custom Knowledge Base & Company Policies
            </h2>
            <p className="text-slate-400 text-sm mt-1">
              Train your AI colleague on cancellation policies, parking,
              insurance, and common caller questions.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowAddForm(!showAddForm)}
          >
            <Plus className="w-4 h-4" />{" "}
            {showAddForm ? "Close Form" : "Add Custom FAQ"}
          </Button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddFaq}
            className="p-5 rounded-xl bg-[#14B8A6]/10 border border-[#14B8A6]/30 space-y-4 mb-6"
          >
            <h3 className="text-sm font-semibold text-[#14B8A6] flex items-center gap-2">
              <BookOpen className="w-4 h-4" /> Teach Your AI a New Question &
              Answer
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <Input
                  label="Caller Question / Topic"
                  placeholder="e.g., Do you require a deposit for new appointments?"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
              </div>
              <Select
                label="Topic Category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as KnowledgeFAQ["category"])
                }
                options={[
                  { value: "policy", label: "Cancellation / Policy" },
                  { value: "parking", label: "Location & Parking" },
                  { value: "pricing", label: "Pricing & Insurance" },
                  { value: "general", label: "General FAQ" },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <div className="md:col-span-3">
                <Input
                  label="Exact AI Response"
                  placeholder="e.g., Yes, we take a $25 refundable deposit which goes toward your service."
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" className="w-full">
                <Plus className="w-4 h-4" /> Add to Brain
              </Button>
            </div>
          </form>
        )}

        <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1">
          {["all", "policy", "parking", "pricing", "general"].map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveFilter(cat)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition cursor-pointer",
                activeFilter === cat
                  ? "bg-[#14B8A6] text-[#0F172A]"
                  : "bg-slate-900 text-slate-400 hover:text-white border border-slate-800"
              )}
            >
              {cat === "all" ? `All Rules (${knowledgeFaqs.length})` : cat}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {filteredFaqs.map((faq) => (
            <div
              key={faq.id}
              className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-start justify-between gap-4"
            >
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-lg bg-[#14B8A6]/15 text-[#14B8A6] mt-0.5">
                  <HelpCircle className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-semibold text-white text-sm">
                      “{faq.question}”
                    </h4>
                    <Badge variant="default">
                      <Tag className="w-3 h-3 mr-1" /> {faq.category}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                    <span className="text-[#14B8A6] font-semibold">
                      AI Answer:
                    </span>{" "}
                    {faq.answer}
                  </p>
                </div>
              </div>

              <button
                onClick={() => removeFaq(faq.id)}
                className="p-2 text-slate-500 hover:text-rose-400 transition cursor-pointer shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="mt-8 flex justify-between">
          <Button variant="outline" onClick={prevStep}>
            ← Back
          </Button>
          <Button onClick={nextStep}>Continue to Live Voice Sandbox →</Button>
        </div>
      </Card>
    </div>
  );
};

export const Step5VoiceAndTest: React.FC = () => {
  const {
    voicePersona,
    setVoicePersona,
    llmProvider,
    llmModel,
    setLlmModel,
    businessName,
    services,
    knowledgeFaqs,
    nextStep,
    prevStep,
  } = useOnboardingStore();

  const selectedModelOption =
    LLM_MODELS.find(
      (m) => m.provider === llmProvider && m.model === llmModel
    ) || LLM_MODELS[0];

  const {
    isCallActive,
    isConnecting,
    isMuted,
    volumeLevel,
    sandboxError,
    transcript,
    startCall,
    stopCall,
    toggleMute,
  } = useVapiWeb(voicePersona.name);

  const [previewingId, setPreviewingId] = useState<string | null>(null);

  useEffect(() => {
    return () => stopPersonaSpeech();
  }, []);

  const handleTogglePreview = (
    e: React.MouseEvent,
    persona: (typeof VOICE_PERSONAS)[number]
  ) => {
    e.stopPropagation();
    setVoicePersona(persona);
    if (previewingId === persona.id) {
      stopPersonaSpeech();
      setPreviewingId(null);
      return;
    }
    setPreviewingId(persona.id);
    speakWithPersona(persona.previewText, persona.name, {
      onStart: () => setPreviewingId(persona.id),
      onEnd: () => setPreviewingId(null),
    });
  };

  return (
    <div className="space-y-6">
      <Card>
        <div className="mb-6">
          <Badge variant="info" className="mb-2">
            Step 5 of 6
          </Badge>
          <h2 className="text-2xl font-bold text-white">
            Choose AI Brain, Voice Persona & Live Audio Sandbox
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            Select your LLM reasoning engine, pick a neural voice, and test your
            AI receptionist live through your microphone.
          </p>
        </div>

        <div className="mb-6">
          <div className="flex items-center justify-between mb-2.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#14B8A6]" /> Select AI
              Brain (LLM Model)
            </label>
            <Badge variant="info">
              Active: {selectedModelOption.name} ({selectedModelOption.latency})
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {LLM_MODELS.map((opt) => {
              const isSelected =
                llmProvider === opt.provider && llmModel === opt.model;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLlmModel(opt.provider, opt.model)}
                  className={cn(
                    "p-3.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between",
                    isSelected
                      ? "bg-[#14B8A6]/15 border-[#14B8A6] shadow-lg shadow-[#14B8A6]/10"
                      : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-bold text-white text-sm">
                        {opt.name}
                      </span>
                      <Badge variant={isSelected ? "success" : "default"}>
                        {opt.latency}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-[#14B8A6] font-medium mb-1">
                      <span>{opt.badge}</span>
                      <span className="text-slate-500">•</span>
                      <span className="text-slate-400">{opt.tierHint}</span>
                    </div>
                    <p className="text-xs text-slate-400 leading-snug">
                      {opt.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#14B8A6]" /> Available
              Neural Voices
            </label>

            {VOICE_PERSONAS.map((persona) => {
              const isSelected = voicePersona.id === persona.id;
              const isPreviewing = previewingId === persona.id;
              return (
                <div
                  key={persona.id}
                  onClick={() => setVoicePersona(persona)}
                  className={cn(
                    "p-3.5 rounded-xl border transition-all cursor-pointer",
                    isSelected
                      ? "bg-[#14B8A6]/15 border-[#14B8A6] shadow-lg shadow-[#14B8A6]/10"
                      : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                  )}
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white text-sm">
                        {persona.name}
                      </span>
                      <Badge variant={isSelected ? "info" : "default"}>
                        {persona.accent}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-400">
                        {persona.gender}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleTogglePreview(e, persona)}
                        className={cn(
                          "inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer",
                          isPreviewing
                            ? "bg-[#14B8A6] text-[#0F172A] border-[#14B8A6]"
                            : "bg-slate-900 text-[#14B8A6] border-slate-700 hover:border-[#14B8A6]"
                        )}
                        title={`Listen to ${persona.name}'s ${persona.gender.toLowerCase()} voice sample`}
                      >
                        {isPreviewing ? (
                          <>
                            <Square className="w-2.5 h-2.5 fill-current" /> Stop
                          </>
                        ) : (
                          <>
                            <Play className="w-2.5 h-2.5 fill-current" /> Preview
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400">{persona.tone}</p>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-7 flex flex-col justify-between p-6 rounded-2xl bg-slate-950/90 border border-slate-800 relative overflow-hidden">
            <div className="flex items-center justify-between z-10">
              <div className="flex items-center gap-2">
                <Radio
                  className={cn(
                    "w-4 h-4",
                    isCallActive
                      ? "text-[#14B8A6] animate-pulse"
                      : "text-slate-600"
                  )}
                />
                <span className="text-xs font-medium text-slate-300">
                  {isCallActive
                    ? `Connected to ${voicePersona.name} (Audio Enabled)`
                    : `Sandbox Ready — ${businessName}`}
                </span>
              </div>
              <Badge variant={isCallActive ? "success" : "default"}>
                {isCallActive
                  ? "LIVE MIC STREAM"
                  : `${services.length} Services • ${knowledgeFaqs.length} FAQs`}
              </Badge>
            </div>

            <div className="my-4">
              <AudioVisualizerOrb
                isActive={isCallActive}
                isConnecting={isConnecting}
                volumeLevel={volumeLevel}
              />
            </div>

            <div className="h-36 overflow-y-auto rounded-xl bg-slate-900/90 border border-slate-800/90 p-3.5 mb-5 space-y-2.5 text-xs">
              {transcript.length === 0 ? (
                <p className="text-slate-500 text-center py-10">
                  Click <strong>&quot;Test My Agent Now&quot;</strong> below to
                  hear {voicePersona.name} greet callers and answer questions
                  about {businessName}.
                </p>
              ) : (
                transcript.map((msg, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      "p-2.5 rounded-lg max-w-[90%]",
                      msg.role === "agent"
                        ? "bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-teal-100 mr-auto"
                        : "bg-slate-800 text-slate-200 ml-auto"
                    )}
                  >
                    <span className="font-bold text-[10px] uppercase tracking-wider block mb-0.5 opacity-70">
                      {msg.role === "agent"
                        ? `${voicePersona.name} (AI Receptionist)`
                        : "Caller"}
                    </span>
                    {msg.text}
                  </div>
                ))
              )}
            </div>

            {sandboxError && (
              <div className="mb-4 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3 z-10">
                <div className="flex items-start gap-2.5 text-xs text-amber-200">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>{sandboxError}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={nextStep}
                  className="shrink-0"
                >
                  Continue to Deployment →
                </Button>
              </div>
            )}

            <div className="flex items-center justify-center gap-3 z-10">
              {!isCallActive ? (
                <Button
                  size="lg"
                  onClick={startCall}
                  isLoading={isConnecting}
                  className="w-full sm:w-auto"
                >
                  <PhoneCall className="w-4 h-4" /> Test My Agent Now (Web Audio)
                </Button>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    onClick={toggleMute}
                    className={cn(
                      isMuted &&
                        "bg-rose-950/60 border-rose-500/40 text-rose-300"
                    )}
                  >
                    {isMuted ? (
                      <MicOff className="w-4 h-4" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                    {isMuted ? "Unmute Mic" : "Mute Mic"}
                  </Button>
                  <Button variant="danger" onClick={stopCall}>
                    <PhoneOff className="w-4 h-4" /> End Test Call
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="mt-8 flex justify-between">
          <Button variant="outline" onClick={prevStep}>
            ← Back
          </Button>
          <Button
            onClick={() => {
              if (isCallActive) stopCall();
              nextStep();
            }}
          >
            Continue to Deployment & Phone Setup →
          </Button>
        </div>
      </Card>
    </div>
  );
};

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  billingCycle?: BillingCycle;
}

const PLAN_PRICES: Record<
  PlanTier,
  {
    name: string;
    monthlyPrice: number;
    annualMonthlyPrice: number;
    annualTotal: number;
    minutes: string;
    overage: string;
  }
> = {
  starter: {
    name: "Starter Receptionist",
    monthlyPrice: 99,
    annualMonthlyPrice: 84,
    annualTotal: 1008,
    minutes: "350 Voice Mins/mo",
    overage: "$0.30/min",
  },
  growth: {
    name: "Growth Autonomous",
    monthlyPrice: 199,
    annualMonthlyPrice: 169,
    annualTotal: 2028,
    minutes: "900 Voice Mins/mo",
    overage: "$0.25/min",
  },
  enterprise: {
    name: "Pro Enterprise",
    monthlyPrice: 399,
    annualMonthlyPrice: 339,
    annualTotal: 4068,
    minutes: "2,000 Voice Mins/mo",
    overage: "$0.22/min",
  },
};

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  billingCycle = "monthly",
}) => {
  const { businessName, planTier } = useOnboardingStore();
  const [cardNumber, setCardNumber] = useState("4242 •••• •••• 4242");
  const [expiry, setExpiry] = useState("08/28");
  const [cvc, setCvc] = useState("884");
  const [cardholder, setCardholder] = useState(businessName || "Alex Rivera");
  const [isProcessing, setIsProcessing] = useState(false);

  const selectedPlan = PLAN_PRICES[planTier];
  const displayPrice =
    billingCycle === "annual"
      ? selectedPlan.annualMonthlyPrice
      : selectedPlan.monthlyPrice;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsProcessing(true);
    setTimeout(() => {
      setIsProcessing(false);
      onSuccess();
    }, 1200);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Activate Subscription & Provision Number"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-4 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 flex items-center justify-between gap-3">
          <div>
            <Badge variant="info" className="mb-1">
              14-Day Free Trial Included
            </Badge>
            <h4 className="font-bold text-white text-base">
              {selectedPlan.name} Plan
            </h4>
            <p className="text-xs text-slate-400">
              {selectedPlan.minutes} • {selectedPlan.overage} overage • Calendar Sync
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-2xl font-extrabold text-white">
              ${displayPrice}
            </span>
            <span className="text-xs text-slate-400 block">
              /mo
              {billingCycle === "annual" &&
                ` • $${selectedPlan.annualTotal.toLocaleString()}/yr (15% off)`}
            </span>
          </div>
        </div>

        <Input
          label="Cardholder Name"
          value={cardholder}
          onChange={(e) => setCardholder(e.target.value)}
          required
        />

        <Input
          label="Card Number (Test Mode Pre-filled)"
          value={cardNumber}
          onChange={(e) => setCardNumber(e.target.value)}
          icon={<CreditCard className="w-4 h-4" />}
          required
        />

        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Expiry Date"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            required
          />
          <Input
            label="CVC"
            value={cvc}
            onChange={(e) => setCvc(e.target.value)}
            required
          />
        </div>

        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center gap-2.5 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-[#14B8A6] shrink-0" />
          <span>
            256-bit SSL encrypted via Stripe. Today&apos;s charge is{" "}
            <strong className="text-white">$0.00</strong> during your 14-day
            trial.
          </span>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isProcessing}>
            <Lock className="w-4 h-4" /> Authorize & Deploy AI Agent
          </Button>
        </div>
      </form>
    </Modal>
  );
};

const PLANS: {
  id: PlanTier;
  name: string;
  monthlyPrice: number;
  annualMonthlyPrice: number;
  annualTotal: number;
  annualSavings: number;
  minutes: string;
  perks: string;
  badge?: string;
}[] = [
  {
    id: "starter",
    name: "Starter",
    monthlyPrice: 99,
    annualMonthlyPrice: 84,
    annualTotal: 1008,
    annualSavings: 180,
    minutes: "350 Voice Mins (~140 Calls)",
    perks: "Google Calendar Booking • Warm Transfers • $0.30/min overage",
  },
  {
    id: "growth",
    name: "Growth",
    monthlyPrice: 199,
    annualMonthlyPrice: 169,
    annualTotal: 2028,
    annualSavings: 360,
    minutes: "900 Voice Mins (~360 Calls)",
    perks:
      "Multi-Dept & DTMF Routing • SMS Reminders • $0.25/min overage",
    badge: "Most Popular",
  },
  {
    id: "enterprise",
    name: "Pro Enterprise",
    monthlyPrice: 399,
    annualMonthlyPrice: 339,
    annualTotal: 4068,
    annualSavings: 720,
    minutes: "2,000 Voice Mins (~800 Calls)",
    perks:
      "BYO SIP/PBX Trunk • Voice API Keys • Priority LLMs • $0.22/min overage",
  },
];

export const Step6CalendarAndPhone: React.FC = () => {
  const state = useOnboardingStore();
  const { updateUser, login } = useAdminStore();
  const { navigateTo } = useCallColleagueNavigation();

  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [showCheckout, setShowCheckout] = useState(false);
  const [otpInput, setOtpInput] = useState("");
  const [otpChannel, setOtpChannel] = useState<"sms" | "call">("sms");
  const [otpMode, setOtpMode] = useState<"twilio" | "dev" | null>(null);
  const [otpDevCode, setOtpDevCode] = useState<string | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [areaCode, setAreaCode] = useState("");
  const [numberType, setNumberType] = useState<PhoneNumberType>("local");
  const [availableNumbers, setAvailableNumbers] = useState<
    AvailablePhoneNumber[]
  >([]);
  const [searchMode, setSearchMode] = useState<"twilio" | "sandbox" | null>(
    null
  );
  const [requiresBundle, setRequiresBundle] = useState(false);
  const [isSearchingNumbers, setIsSearchingNumbers] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [useByoTwilio, setUseByoTwilio] = useState(false);
  const [byoAccountSid, setByoAccountSid] = useState("");
  const [byoAuthToken, setByoAuthToken] = useState("");
  const [byoPhoneNumber, setByoPhoneNumber] = useState("");

  const selectedCarrier =
    CARRIER_FORWARDING_CODES.find((c) => c.id === state.selectedCarrierId) ||
    CARRIER_FORWARDING_CODES[0];

  const runNumberSearch = async (
    targetCountry: PhoneCountry = state.phoneCountry,
    targetAreaCode: string = areaCode,
    targetNumberType: PhoneNumberType = numberType
  ) => {
    setIsSearchingNumbers(true);
    setSearchError(null);
    try {
      const res = await api.searchAvailableNumbers(
        targetCountry,
        targetAreaCode,
        targetNumberType
      );
      setAvailableNumbers(res.numbers || []);
      setSearchMode(res.mode);
      setRequiresBundle(Boolean(res.requiresBundle));
      if (res.error) {
        setSearchError(res.error);
      }
      if (res.numbers && res.numbers.length > 0) {
        const stillExists = res.numbers.some(
          (n) => n.phoneNumber === state.selectedPhoneNumber
        );
        if (!stillExists) {
          state.setSelectedPhoneNumber(res.numbers[0].phoneNumber);
        }
      }
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : "Failed to search phone numbers."
      );
    } finally {
      setIsSearchingNumbers(false);
    }
  };

  useEffect(() => {
    if (
      (state.telephonySetupType !== "new_dedicated_number" &&
        state.telephonySetupType !== "call_forwarding") ||
      useByoTwilio
    ) {
      return;
    }
    let cancelled = false;
    api
      .searchAvailableNumbers(state.phoneCountry, areaCode, numberType)
      .then((res) => {
        if (cancelled) return;
        setAvailableNumbers(res.numbers || []);
        setSearchMode(res.mode);
        setRequiresBundle(Boolean(res.requiresBundle));
        setSearchError(res.error || null);
        if (res.numbers && res.numbers.length > 0) {
          const stillExists = res.numbers.some(
            (n) => n.phoneNumber === state.selectedPhoneNumber
          );
          if (!stillExists) {
            state.setSelectedPhoneNumber(res.numbers[0].phoneNumber);
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setSearchError(
          err instanceof Error
            ? err.message
            : "Failed to search phone numbers."
        );
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.telephonySetupType, state.phoneCountry, numberType, useByoTwilio]);

  const handleSendOtp = async () => {
    if (!state.forwardingNumber.trim()) return;
    setIsSendingOtp(true);
    setOtpError(null);
    try {
      const res = await api.triggerOtpVerification(
        state.forwardingNumber,
        otpChannel,
        state.timezone
      );
      setOtpMode(res.mode);
      setOtpDevCode(res.demoCode || null);
      setOtpSent(true);
    } catch (err) {
      setOtpError(
        err instanceof Error
          ? err.message
          : "Could not send verification code."
      );
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!state.forwardingNumber.trim() || !otpInput.trim()) return;
    setIsVerifyingOtp(true);
    setOtpError(null);
    try {
      const result = await api.verifyOtpCode(
        state.forwardingNumber,
        otpInput,
        undefined,
        state.timezone
      );
      if (result.verified) {
        state.setNumberVerified(true);
        setOtpDevCode(null);
        setOtpError(null);
      } else {
        setOtpError(
          otpMode === "dev" && otpDevCode
            ? "Invalid code. Enter the dev code shown above."
            : "Invalid or expired verification code. Please check and try again."
        );
      }
    } catch (err) {
      setOtpError(
        err instanceof Error
          ? err.message
          : "Verification request failed. Please try again."
      );
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const copyDialCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleProvisionConfirm = async () => {
    setShowCheckout(false);
    setIsProvisioning(true);
    setProvisionError(null);

    try {
      const response = await api.provisionAgent({
        businessName: state.businessName,
        industry: state.industry,
        customIndustry:
          state.industry === "custom" ? state.customIndustry.trim() : undefined,
        timezone: state.timezone,
        operatingHours: state.operatingHours,
        services: state.services,
        departments: state.departments,
        knowledgeFaqs: state.knowledgeFaqs,
        voicePersona: state.voicePersona,
        llmProvider: state.llmProvider,
        llmModel: state.llmModel,
        googleCalendarConnected: state.googleCalendarConnected,
        calendarEmail: state.calendarEmail,
        telephonySetupType: state.telephonySetupType,
        forwardingNumber: state.forwardingNumber,
        selectedCarrierId: state.selectedCarrierId,
        isNumberVerified: state.isNumberVerified,
        sipConfig: state.sipConfig,
        planTier: state.planTier,
        phoneCountry: state.phoneCountry,
        selectedPhoneNumber:
          useByoTwilio && byoPhoneNumber.trim()
            ? byoPhoneNumber.trim()
            : state.selectedPhoneNumber || undefined,
        byoTwilio:
          useByoTwilio &&
          byoAccountSid.trim() &&
          byoAuthToken.trim() &&
          byoPhoneNumber.trim()
            ? {
                accountSid: byoAccountSid.trim(),
                authToken: byoAuthToken.trim(),
                phoneNumber: byoPhoneNumber.trim(),
              }
            : undefined,
      });

      state.setProvisionedResult(response.agentId, response.virtualPhoneNumber);
      login("owner@yourbusiness.com", state.businessName);
      updateUser({
        id: response.agentId,
        businessName: state.businessName,
        industry: state.industry,
        customIndustry:
          state.industry === "custom" ? state.customIndustry.trim() : undefined,
        virtualPhoneNumber: response.virtualPhoneNumber,
        telephonySetupType: state.telephonySetupType,
        forwardingNumber: state.forwardingNumber,
        selectedCarrierId: state.selectedCarrierId,
        isNumberVerified: state.isNumberVerified,
        phoneCountry: state.phoneCountry,
        timezone: state.timezone,
        planTier: state.planTier,
        voicePersona: state.voicePersona,
        llmProvider: state.llmProvider,
        llmModel: state.llmModel,
        services: state.services,
        departments: state.departments,
        knowledgeFaqs: state.knowledgeFaqs,
        operatingHours: state.operatingHours,
      });
      navigateTo("success");
    } catch (error) {
      setProvisionError(
        error instanceof Error
          ? error.message
          : "Failed to provision Vapi agent."
      );
    } finally {
      setIsProvisioning(false);
    }
  };

  const isDeployDisabled =
    (state.telephonySetupType === "call_forwarding" &&
      !state.forwardingNumber.trim()) ||
    (state.telephonySetupType === "sip_pbx_trunk" &&
      !state.sipConfig.sipUri.trim()) ||
    ((state.telephonySetupType === "new_dedicated_number" ||
      state.telephonySetupType === "call_forwarding") &&
      useByoTwilio &&
      (!byoAccountSid.trim() ||
        !byoAuthToken.trim() ||
        !byoPhoneNumber.trim()));

  const cleanSelectedAiNumber =
    (useByoTwilio && byoPhoneNumber.trim()
      ? byoPhoneNumber.trim()
      : state.selectedPhoneNumber
    ).replace(/[^\d+]/g, "") || "800945XXXX";

  return (
    <div className="space-y-6">
      <Card>
        <div className="mb-6">
          <Badge variant="info" className="mb-2">
            Step 6 of 6 — Final Step
          </Badge>
          <h2 className="text-2xl font-bold text-white">
            Calendar Sync & Telephony Integration
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            Connect your booking calendar and choose how callers will reach your
            AI receptionist.
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-slate-950/70 border border-slate-800 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-3 rounded-xl bg-[#14B8A6]/15 text-[#14B8A6]">
              <Calendar className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-white">
                  Google Calendar Real-Time Sync
                </h3>
                {state.googleCalendarConnected && (
                  <Badge variant="success">Connected</Badge>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {state.googleCalendarConnected
                  ? `Synced with ${state.calendarEmail} — AI checks conflicts before booking.`
                  : "After you deploy, open Agent Settings and click Connect Google Calendar so your AI can read free/busy slots and create events."}
              </p>
            </div>
          </div>

          <Badge variant="default">Connect after deploy</Badge>
        </div>

        <div className="mb-6">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 block mb-3">
            Select Telephony Deployment Method
          </label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {(
              [
                {
                  id: "new_dedicated_number",
                  title: "1. New Dedicated Line",
                  subtitle: "Instant Cloud Provisioning",
                  desc: "We assign a fresh toll-free or local virtual number ready to take calls immediately.",
                  icon: Phone,
                },
                {
                  id: "call_forwarding",
                  title: "2. Keep Existing Phone",
                  subtitle: "Mobile or Landline Divert",
                  desc: "Keep your current business number and forward unanswered or all calls to your AI.",
                  icon: Smartphone,
                },
                {
                  id: "sip_pbx_trunk",
                  title: "3. Connect Existing PBX",
                  subtitle: "SIP Trunk / 3CX / Twilio",
                  desc: "Bridge your existing VoIP PBX or SIP trunk directly to our Vapi voice cluster.",
                  icon: Server,
                },
              ] as const
            ).map((option) => {
              const Icon = option.icon;
              const isSelected = state.telephonySetupType === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() =>
                    state.setTelephonySetupType(
                      option.id as TelephonySetupType
                    )
                  }
                  className={cn(
                    "p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between",
                    isSelected
                      ? "bg-[#14B8A6]/15 border-[#14B8A6] shadow-lg shadow-[#14B8A6]/10"
                      : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <div className="p-2 rounded-lg bg-[#14B8A6]/15 text-[#14B8A6]">
                        <Icon className="w-4 h-4" />
                      </div>
                      {isSelected && (
                        <CheckCircle2 className="w-4 h-4 text-[#14B8A6]" />
                      )}
                    </div>
                    <h4 className="font-bold text-white text-sm">
                      {option.title}
                    </h4>
                    <span className="text-[11px] text-[#14B8A6] font-medium block mb-1.5">
                      {option.subtitle}
                    </span>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {option.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {(state.telephonySetupType === "new_dedicated_number" ||
            state.telephonySetupType === "call_forwarding") && (
            <div className="mt-4 p-5 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <Phone className="w-4 h-4 text-[#14B8A6]" />
                      Choose Your Dedicated Local AI Number
                    </h4>
                    {searchMode && !useByoTwilio && (
                      <Badge
                        variant={searchMode === "twilio" ? "success" : "info"}
                      >
                        {searchMode === "twilio"
                          ? "Live Twilio Inventory"
                          : "Sandbox Preview"}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {state.telephonySetupType === "call_forwarding"
                      ? "Pick the local AI line your existing business number will forward calls to."
                      : "Search by country and area code, then click to reserve your AI line."}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setUseByoTwilio((v) => !v)}
                  className={cn(
                    "px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer",
                    useByoTwilio
                      ? "bg-[#14B8A6]/15 border-[#14B8A6] text-[#14B8A6]"
                      : "bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500"
                  )}
                >
                  {useByoTwilio
                    ? "← Back to Managed Number Search"
                    : "Bring Your Own Twilio Account"}
                </button>
              </div>

              {useByoTwilio ? (
                <div className="p-4 rounded-xl bg-slate-900/90 border border-[#14B8A6]/30 space-y-3">
                  <p className="text-xs text-slate-300">
                    Connect a number already purchased in your own Twilio
                    account (great for instant UK local or Australia +61 lines).
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <Input
                      label="Twilio Account SID"
                      placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                      value={byoAccountSid}
                      onChange={(e) => setByoAccountSid(e.target.value)}
                    />
                    <Input
                      label="Twilio Auth Token"
                      type="password"
                      placeholder="••••••••••••••••••••••••••••••••"
                      value={byoAuthToken}
                      onChange={(e) => setByoAuthToken(e.target.value)}
                    />
                    <Input
                      label="Existing Twilio Number (E.164)"
                      placeholder="e.g., +442079460101 or +61280152104"
                      value={byoPhoneNumber}
                      onChange={(e) => setByoPhoneNumber(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <Select
                      label="Country"
                      value={state.phoneCountry}
                      onChange={(e) => {
                        const next = e.target.value as PhoneCountry;
                        state.setPhoneCountry(next);
                        if (next === "GB") {
                          setNumberType("mobile");
                        } else if (numberType === "mobile") {
                          setNumberType("local");
                        }
                      }}
                      options={[
                        { value: "US", label: "United States (+1)" },
                        { value: "GB", label: "United Kingdom (+44)" },
                        { value: "AU", label: "Australia (+61)" },
                      ]}
                    />

                    <Select
                      label="Number Type"
                      value={numberType}
                      onChange={(e) =>
                        setNumberType(e.target.value as PhoneNumberType)
                      }
                      options={[
                        { value: "local", label: "Local Number" },
                        { value: "mobile", label: "Mobile Number" },
                        { value: "tollfree", label: "Toll-Free" },
                      ]}
                    />

                    <Input
                      label="Area Code / Prefix (Optional)"
                      placeholder={
                        state.phoneCountry === "US"
                          ? "e.g., 415 or 212"
                          : state.phoneCountry === "GB"
                          ? "e.g., 20 or 7400"
                          : "e.g., 02 or 03"
                      }
                      value={areaCode}
                      onChange={(e) => setAreaCode(e.target.value)}
                    />

                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        void runNumberSearch(
                          state.phoneCountry,
                          areaCode,
                          numberType
                        )
                      }
                      isLoading={isSearchingNumbers}
                      className="w-full"
                    >
                      <Search className="w-4 h-4" />
                      <span>Search Numbers</span>
                    </Button>
                  </div>

                  {requiresBundle && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                      <span>
                        {state.phoneCountry === "GB"
                          ? "UK (+44) numbers require an approved Twilio Regulatory Bundle (mobile +44 7xx accepts any country address, or use BYO Twilio)."
                          : "Australia (+61) numbers require an approved AU Regulatory Bundle with Twilio, or click Bring Your Own Twilio Account above."}
                      </span>
                    </div>
                  )}

                  {searchError && (
                    <p className="text-xs text-rose-400 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5" /> {searchError}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {availableNumbers.map((num) => {
                      const isPicked =
                        state.selectedPhoneNumber === num.phoneNumber;
                      return (
                        <button
                          key={num.phoneNumber}
                          type="button"
                          onClick={() =>
                            state.setSelectedPhoneNumber(num.phoneNumber)
                          }
                          className={cn(
                            "p-3.5 rounded-xl border text-left transition flex items-center justify-between gap-3 cursor-pointer",
                            isPicked
                              ? "bg-[#14B8A6]/15 border-[#14B8A6] shadow-sm"
                              : "bg-slate-900/70 border-slate-800 hover:border-slate-700"
                          )}
                        >
                          <div>
                            <div className="font-mono text-sm font-bold text-white">
                              {num.friendlyName || num.phoneNumber}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {num.locality}
                              {num.region ? `, ${num.region}` : ""} •{" "}
                              <span className="text-[#14B8A6]">
                                {num.monthlyPrice}
                              </span>
                            </div>
                          </div>
                          {isPicked ? (
                            <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
                          ) : (
                            <span className="text-[11px] text-slate-500 font-medium shrink-0">
                              Select
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {state.telephonySetupType === "call_forwarding" && (
            <div className="mt-4 p-5 rounded-2xl bg-slate-950/90 border border-[#14B8A6]/30 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <div>
                  <Input
                    label="Your Existing Business Phone Number"
                    placeholder="e.g., +94 77 123 4567 or +1 (555) 234-5678"
                    value={state.forwardingNumber}
                    onChange={(e) => {
                      state.setForwardingNumber(e.target.value);
                      state.setNumberVerified(false);
                      setOtpSent(false);
                      setOtpInput("");
                      setOtpError(null);
                      setOtpDevCode(null);
                    }}
                  />
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    We bind an AI routing bridge number to accept forwarded
                    calls from this line.
                  </p>
                </div>

                <Select
                  label="Select Your Telecom Carrier (For Star Codes)"
                  value={state.selectedCarrierId}
                  onChange={(e) => state.setSelectedCarrierId(e.target.value)}
                  options={CARRIER_FORWARDING_CODES.map((c) => ({
                    value: c.id,
                    label: `${c.name} (${c.country})`,
                  }))}
                />
              </div>

              {state.departments.some((d) =>
                phonesCollide(d.phoneNumber, state.forwardingNumber)
              ) && (
                <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-rose-200">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-white block">
                        Call-Forwarding Loop Detected with Step 3 Transfer Line!
                      </strong>
                      Your forwarded office number ({state.forwardingNumber}) is
                      also listed as a Step 3 transfer destination (
                      {state.departments
                        .filter((d) =>
                          phonesCollide(d.phoneNumber, state.forwardingNumber)
                        )
                        .map((d) => d.name)
                        .join(", ")}
                      ). Our backend Loop Guard will automatically skip that
                      transfer line so calls don&apos;t loop — update Step 3 to
                      use a direct staff mobile number instead.
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => state.setStep(3)}
                    className="shrink-0"
                  >
                    Edit Step 3 Transfers
                  </Button>
                </div>
              )}

              <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <KeyRound className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h5 className="text-xs font-bold text-white uppercase tracking-wider">
                          Caller-ID Ownership Verification
                        </h5>
                        {state.isNumberVerified ? (
                          <Badge variant="success">Verified</Badge>
                        ) : (
                          <Badge variant="warning">Recommended</Badge>
                        )}
                        {otpMode === "twilio" && otpSent && !state.isNumberVerified && (
                          <Badge variant="info">Twilio Verify Live</Badge>
                        )}
                        {otpMode === "dev" && otpDevCode && !state.isNumberVerified && (
                          <Badge variant="default">Dev OTP: {otpDevCode}</Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {state.isNumberVerified
                          ? `Line ${state.forwardingNumber} is verified for seamless Call-Divert.`
                          : "Verify ownership via SMS or automated Voice Call (use Voice Call for office landlines)."}
                      </p>
                    </div>
                  </div>

                  {!state.isNumberVerified && (
                    <div className="flex flex-wrap items-center gap-2">
                      {!otpSent ? (
                        <>
                          <div className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setOtpChannel("sms")}
                              className={cn(
                                "px-2.5 py-1 rounded-md font-semibold transition cursor-pointer",
                                otpChannel === "sms"
                                  ? "bg-[#14B8A6] text-[#0F172A]"
                                  : "text-slate-400 hover:text-white"
                              )}
                            >
                              SMS
                            </button>
                            <button
                              type="button"
                              onClick={() => setOtpChannel("call")}
                              className={cn(
                                "px-2.5 py-1 rounded-md font-semibold transition cursor-pointer",
                                otpChannel === "call"
                                  ? "bg-[#14B8A6] text-[#0F172A]"
                                  : "text-slate-400 hover:text-white"
                              )}
                            >
                              Voice Call
                            </button>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={!state.forwardingNumber.trim()}
                            isLoading={isSendingOtp}
                            onClick={handleSendOtp}
                          >
                            Send {otpChannel === "call" ? "Voice" : "SMS"} OTP
                          </Button>
                        </>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder="Enter 6-digit code"
                            value={otpInput}
                            onChange={(e) => setOtpInput(e.target.value)}
                            className="w-36 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-[#14B8A6] focus:outline-none"
                          />
                          <Button
                            type="button"
                            size="sm"
                            isLoading={isVerifyingOtp}
                            onClick={handleVerifyOtp}
                          >
                            Verify
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            isLoading={isSendingOtp}
                            onClick={handleSendOtp}
                          >
                            Resend
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {otpError && (
                <p className="text-xs text-rose-400 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" /> {otpError}
                </p>
              )}

              <div className="p-4 rounded-xl bg-[#14B8A6]/10 border border-[#14B8A6]/25">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[#14B8A6]">
                    {selectedCarrier.name} Call-Divert Cheat Sheet (Dial after
                    deployment)
                  </span>
                  <Badge variant="info">{selectedCarrier.country}</Badge>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  {[
                    {
                      label: "Forward All Calls (24/7)",
                      code: selectedCarrier.forwardAll.replace(
                        "{AI_NUMBER}",
                        cleanSelectedAiNumber
                      ),
                    },
                    {
                      label: "Forward If Busy / No Answer",
                      code: selectedCarrier.forwardBusyNoAnswer.replace(
                        "{AI_NUMBER}",
                        cleanSelectedAiNumber
                      ),
                    },
                    {
                      label: "Disable Forwarding",
                      code: selectedCarrier.cancelForwarding,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-400 block">
                          {item.label}
                        </span>
                        <code className="text-[#14B8A6] font-mono font-bold truncate block">
                          {item.code}
                        </code>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <a
                          href={`tel:${encodeURIComponent(item.code)}`}
                          className="px-2 py-1 rounded bg-[#14B8A6]/15 text-[#14B8A6] hover:bg-[#14B8A6]/25 text-[10px] font-semibold"
                          title="Tap on mobile to dial code"
                        >
                          Dial
                        </a>
                        <button
                          type="button"
                          onClick={() => copyDialCode(item.code)}
                          className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                          title="Copy dial string"
                        >
                          {copiedCode === item.code ? (
                            <Check className="w-3.5 h-3.5 text-[#14B8A6]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {state.telephonySetupType === "sip_pbx_trunk" && (
            <div className="mt-4 p-5 rounded-2xl bg-slate-950/90 border border-[#14B8A6]/30 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#14B8A6]" /> SIP Trunk / VoIP
                  PBX Configuration
                </h4>
                <Badge variant="info">RFC 3261 Compliant</Badge>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <Input
                    label="Inbound SIP Termination URI / Domain"
                    placeholder="e.g., sip:reception@pbx.yourcompany.com:5060"
                    value={state.sipConfig.sipUri}
                    onChange={(e) =>
                      state.setSipConfig({ sipUri: e.target.value })
                    }
                  />
                </div>
                <Select
                  label="Signaling Transport"
                  value={state.sipConfig.transport}
                  onChange={(e) =>
                    state.setSipConfig({
                      transport: e.target.value as "UDP" | "TCP" | "TLS",
                    })
                  }
                  options={[
                    { value: "UDP", label: "UDP (Standard Port 5060)" },
                    { value: "TCP", label: "TCP (Port 5060)" },
                    { value: "TLS", label: "TLS Encrypted (SIPS Port 5061)" },
                  ]}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="PBX Auth Username (Optional)"
                  placeholder="e.g., vapi_trunk_user"
                  value={state.sipConfig.authUsername}
                  onChange={(e) =>
                    state.setSipConfig({ authUsername: e.target.value })
                  }
                />
                <Input
                  label="Codec Negotiation"
                  value="PCMU (G.711u) / Opus 48kHz Low-Latency"
                  disabled
                />
              </div>
            </div>
          )}

          {!useByoTwilio &&
            state.telephonySetupType !== "sip_pbx_trunk" &&
            (() => {
              const step6CrossCountryDepts = state.departments.filter((d) =>
                isCrossCountryTransfer(
                  d.phoneNumber,
                  state.phoneCountry,
                  state.timezone
                )
              );
              if (step6CrossCountryDepts.length === 0) return null;
              return (
                <div className="mt-4 p-4 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-200">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-white block">
                        International Transfer Line Will Be Skipped on Managed{" "}
                        {state.phoneCountry} Line
                      </strong>
                      Step 3 transfer line(s){" "}
                      {step6CrossCountryDepts
                        .map((d) => `${d.name} (${d.phoneNumber})`)
                        .join(", ")}{" "}
                      cross outside {COUNTRY_DIAL_PREFIX[state.phoneCountry]}. To
                      protect against international toll charges, warm transfers
                      to those numbers are blocked unless you use a domestic
                      number or connect Bring Your Own Twilio.
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => state.setStep(3)}
                    >
                      Edit Step 3
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setUseByoTwilio(true)}
                    >
                      Use BYO Twilio
                    </Button>
                  </div>
                </div>
              );
            })()}
        </div>

        <div className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Select Subscription Plan (14-Day Free Trial)
            </label>

            <div className="inline-flex items-center p-1 rounded-xl bg-slate-950 border border-slate-800">
              <button
                type="button"
                onClick={() => setBillingCycle("monthly")}
                className={cn(
                  "px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer",
                  billingCycle === "monthly"
                    ? "bg-[#14B8A6] text-[#0F172A]"
                    : "text-slate-400 hover:text-white"
                )}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("annual")}
                className={cn(
                  "px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5",
                  billingCycle === "annual"
                    ? "bg-[#14B8A6] text-[#0F172A]"
                    : "text-slate-400 hover:text-white"
                )}
              >
                Annual
                <span
                  className={cn(
                    "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                    billingCycle === "annual"
                      ? "bg-[#0F172A]/20 text-[#0F172A]"
                      : "bg-[#14B8A6]/15 text-[#14B8A6]"
                  )}
                >
                  Save 15%
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {PLANS.map((plan) => {
              const isSelected = state.planTier === plan.id;
              const activePrice =
                billingCycle === "annual"
                  ? plan.annualMonthlyPrice
                  : plan.monthlyPrice;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => state.setPlanTier(plan.id)}
                  className={cn(
                    "p-4 rounded-xl border text-left transition-all cursor-pointer relative",
                    isSelected
                      ? "bg-[#14B8A6]/15 border-[#14B8A6] shadow-lg"
                      : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                  )}
                >
                  {plan.badge && (
                    <span className="absolute -top-2.5 right-3 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#14B8A6] text-[#0F172A]">
                      {plan.badge}
                    </span>
                  )}
                  <p className="text-xs text-slate-400 font-medium">
                    {plan.name}
                  </p>
                  <div className="flex items-baseline gap-2 mt-0.5">
                    <p className="text-xl font-extrabold text-white">
                      ${activePrice}/mo
                    </p>
                    {billingCycle === "annual" && (
                      <span className="text-xs text-slate-500 line-through">
                        ${plan.monthlyPrice}
                      </span>
                    )}
                  </div>
                  {billingCycle === "annual" && (
                    <p className="text-[11px] text-[#2DD4BF] mt-0.5">
                      Billed ${plan.annualTotal.toLocaleString()}/yr • Save $
                      {plan.annualSavings}/yr
                    </p>
                  )}
                  <p className="text-xs font-semibold text-[#14B8A6] mt-1">
                    {plan.minutes}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1.5 leading-snug">
                    {plan.perks}
                  </p>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-slate-400 mt-2.5">
            Need extra minutes during busy weeks? Add prepaid Top-Up packs
            anytime from the Admin Portal:{" "}
            <span className="text-slate-200 font-medium">
              100 mins ($25) • 250 mins ($59) • 500 mins ($110)
            </span>{" "}
            — 90-day rollover.
          </p>
        </div>

        <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800/90 space-y-2 text-xs">
          <div className="flex items-center gap-2 text-slate-300 font-semibold mb-2">
            <ShieldCheck className="w-4 h-4 text-[#14B8A6]" />
            Agent Configuration Recap
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-slate-400">
            <div>
              <span className="block text-[10px] uppercase">Business</span>
              <strong className="text-white">{state.businessName}</strong>
            </div>
            <div>
              <span className="block text-[10px] uppercase">Voice & Brain</span>
              <strong className="text-white">
                {state.voicePersona.name} • {state.llmModel}
              </strong>
            </div>
            <div>
              <span className="block text-[10px] uppercase">Knowledge</span>
              <strong className="text-white">
                {state.services.length} Services • {state.knowledgeFaqs.length}{" "}
                FAQs
              </strong>
            </div>
            <div>
              <span className="block text-[10px] uppercase">Escalation</span>
              <strong className="text-white">
                {state.departments.length} Transfer Lines
              </strong>
            </div>
          </div>
        </div>

        {provisionError && (
          <div className="mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{provisionError}</span>
          </div>
        )}

        <div className="mt-8 flex justify-between items-center">
          <Button variant="outline" onClick={state.prevStep}>
            ← Back
          </Button>
          <Button
            size="lg"
            onClick={() => setShowCheckout(true)}
            isLoading={isProvisioning}
            disabled={isDeployDisabled}
          >
            <CheckCircle2 className="w-5 h-5" /> Deploy AI Receptionist Live{" "}
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </Card>

      <CheckoutModal
        isOpen={showCheckout}
        onClose={() => setShowCheckout(false)}
        onSuccess={handleProvisionConfirm}
        billingCycle={billingCycle}
      />
    </div>
  );
};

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

export const OnboardingStudio: React.FC = () => {
  const { currentStep, resetWizard } = useOnboardingStore();
  const { activeView, navigateTo } = useCallColleagueNavigation();
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);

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
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl bg-[#0B1221]/85 border border-slate-800/80 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#14B8A6] flex items-center justify-center shadow-lg shadow-[#14B8A6]/25">
            <PhoneCall className="w-5 h-5 text-[#0F172A] stroke-[2.2]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-base tracking-tight text-white">
                CallColleague<span className="text-[#14B8A6]">.ai</span>
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-widest px-2 py-0.5 rounded-full bg-[#14B8A6]/15 text-[#14B8A6] border border-[#14B8A6]/30">
                Agent Setup Studio
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              6-Step Autonomous Voice Receptionist Provisioning Wizard
            </p>
          </div>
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
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-[#14B8A6] bg-[#14B8A6]/10 border border-[#14B8A6]/25 px-2.5 py-1 rounded-lg">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Auto-saved</span>
          </div>

          <button
            onClick={() => navigateTo("dashboard")}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#14B8A6] hover:text-white px-3 py-1.5 rounded-lg bg-[#14B8A6]/12 hover:bg-[#14B8A6]/25 border border-[#14B8A6]/30 transition cursor-pointer"
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            <span>Client Portal</span>
          </button>

          <button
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
