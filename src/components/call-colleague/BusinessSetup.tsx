"use client";

import React, { useState } from "react";
import { Building2, Clock, Globe, Check, Wand2, Briefcase, ArrowLeft, Scissors, Stethoscope, Plane, Scale } from "lucide-react";
import { useOnboardingStore, useCallColleagueNavigation } from "./CallColleagueContext";
import { INDUSTRY_TEMPLATES } from "./industryTemplates";
import { IndustryType } from "./types";
import { Card, Button, Badge, Input, Select, cn } from "./ui";

import { browserTimezone, timezoneOptions, localPreview } from "./timezones";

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
  const { navigateTo } = useCallColleagueNavigation();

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

  const [minute, setMinute] = useState<number | null>(null);
  React.useEffect(() => {
    const tick = () => setMinute(Math.floor(Date.now() / 60000));
    tick();
    const timer = window.setInterval(tick, 10000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const zones = React.useMemo(() => minute === null ? [] :
    timezoneOptions(timezone, new Date(minute * 60000)), [timezone, minute]);

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex items-start justify-between mb-6">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-white">
              Business identity
            </h2>
            <p className="text-slate-400 text-sm mt-1">
              Choose a template to prefill services, call routing and FAQs. You can edit them later.
            </p>
          </div>
        </div>

        <div className="mb-6">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 block mb-3">
            Industry template
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {(Object.keys(INDUSTRY_TEMPLATES) as IndustryType[]).map((key) => {
                const template = INDUSTRY_TEMPLATES[key];
                const isSelected = industry === key;
                const IndustryIcon = INDUSTRY_ICON_MAP[key] || Building2;
                return (
                  <button
                    key={key}
                    aria-pressed={isSelected}
                    type="button"
                    onClick={() => {
                      if (key !== "custom") setIsOtherIndustry(false);
                      applyIndustryTemplate(key);
                    }}
                    className={cn(
                      "cc-industry p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between",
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
                onClick={() => setBusinessInfo({ timezone: browserTimezone() })}
                className="text-[11px] text-[#14B8A6] hover:text-[#2DD4BF] flex items-center gap-1 cursor-pointer"
              >
                <Globe className="w-3 h-3" /> Auto-detect
              </button>
            </div>
            <Select
              aria-label="Operating timezone"
              options={zones}
              searchable
              value={timezone}
              onChange={(e) => setBusinessInfo({ timezone: e.target.value })}
            />
            {minute !== null && (
              <p className="flex items-center gap-1.5 text-xs text-slate-400">
                <Clock size={13} aria-hidden="true" />
                {localPreview(timezone, new Date(minute * 60000))}
              </p>
            )}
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

        <div className="mt-6 flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigateTo("dashboard")}
          >
            <ArrowLeft className="w-4 h-4" /> Back to Portal
          </Button>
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
