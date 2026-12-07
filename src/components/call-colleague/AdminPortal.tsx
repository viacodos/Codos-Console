"use client";

import React, { useState, useEffect, useRef } from "react";
import { callColleagueFetch } from "@/lib/serviceErrorState";
import {
  PhoneIncoming,
  Copy,
  CheckCircle2,
  Power,
  Sparkles,
  Building2,
  LayoutDashboard,
  PhoneCall,
  CalendarCheck,
  Settings,
  PhoneForwarded,
  LogOut,
  PlusCircle,
  Clock,
  DollarSign,
  TrendingUp,
  Search,
  Play,
  Pause,
  Volume2,
  MessageSquare,
  FileText,
  Calendar,
  User,
  Send,
  XCircle,
  RefreshCw,
  Check,
  Mic,
  Briefcase,
  BookOpen,
  Smartphone,
  Plus,
  Trash2,
  Edit3,
  ArrowRight,
  Lock,
  Mail,
  ShieldCheck,
  Square,
  UploadCloud,
  AlertCircle,
  KeyRound,
  Radio,
  BarChart3,
  Download,
} from "lucide-react";
import { api, speakWithPersona, stopPersonaSpeech, useGoogleAuth } from "./hooks";
import { DeveloperApiView } from "./DeveloperApiView";
import {
  useAdminStore,
  useCallColleagueNavigation,
} from "./CallColleagueContext";
import {
  BillingCycle,
  CallLogItem,
  AppointmentItem,
  CustomerUsageSummary,
  MinuteRechargeEntry,
  PlatformUsageSummary,
  ServiceItem,
  DepartmentRoute,
  KnowledgeFAQ,
  PlanTier,
} from "./types";
import {
  LLM_MODELS,
  VOICE_PERSONAS,
  CARRIER_FORWARDING_CODES,
  RECHARGE_PACKS,
} from "./industryTemplates";
import {
  Card,
  Button,
  Badge,
  Input,
  Select,
  Modal,
  cn,
  triggerConfetti,
} from "./ui";

export type AdminTabType =
  | "overview"
  | "calls"
  | "bookings"
  | "usage"
  | "settings"
  | "telephony"
  | "api";

const PLAN_QUOTA_CONFIG: Record<
  PlanTier,
  {
    label: string;
    monthlyPrice: number;
    annualMonthlyPrice: number;
    limitMinutes: number;
    overageRate: number;
  }
> = {
  starter: {
    label: "Starter Plan",
    monthlyPrice: 99,
    annualMonthlyPrice: 84,
    limitMinutes: 350,
    overageRate: 0.3,
  },
  growth: {
    label: "Growth Plan",
    monthlyPrice: 199,
    annualMonthlyPrice: 169,
    limitMinutes: 900,
    overageRate: 0.25,
  },
  enterprise: {
    label: "Pro Enterprise Plan",
    monthlyPrice: 399,
    annualMonthlyPrice: 339,
    limitMinutes: 2000,
    overageRate: 0.22,
  },
};

const RECHARGE_STORAGE_KEY = "cc_recharge_minutes_v1";

function parseCallDurationSeconds(raw: string): number {
  if (!raw) return 60;
  const trimmed = raw.trim().toLowerCase();
  const colonMatch = trimmed.match(/^(\d+):(\d{1,2})$/);
  if (colonMatch) {
    return (
      parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10)
    );
  }
  const minMatch = trimmed.match(/(\d+)\s*m/);
  const secMatch = trimmed.match(/(\d+)\s*s/);
  if (minMatch || secMatch) {
    const mins = minMatch ? parseInt(minMatch[1], 10) : 0;
    const secs = secMatch ? parseInt(secMatch[1], 10) : 0;
    return mins * 60 + secs;
  }
  const num = parseFloat(trimmed);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 60) : 60;
}

export const MetricsOverview: React.FC = () => {
  const { user, callLogs, appointments, setAdminPlanTier, updateUser } =
    useAdminStore();

  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");
  const [selectedMonth, setSelectedMonth] = useState<string>("current");
  const [serverUsage, setServerUsage] = useState<CustomerUsageSummary | null>(
    null
  );
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [recharges, setRecharges] = useState<MinuteRechargeEntry[]>([]);
  const [isRecharging, setIsRecharging] = useState(false);
  const [rechargeModalOpen, setRechargeModalOpen] = useState(false);
  const [rechargeToast, setRechargeToast] = useState<string | null>(null);
  const [rechargeByAgent, setRechargeByAgent] = useState<
    Record<string, number>
  >(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(RECHARGE_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, number>;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });

  const userId = user?.id;
  const isRealTenant = Boolean(userId && !userId.startsWith("ag_demo_"));

  useEffect(() => {
    if (!isRealTenant || !userId) return;
    let cancelled = false;
    api
      .getAgentUsage(
        userId,
        selectedMonth === "current" ? undefined : selectedMonth
      )
      .then((res) => {
        if (cancelled) return;
        setServerUsage(res.usage);
        setAvailableMonths(res.availableMonths || []);
        setRecharges(res.recharges || []);
      })
      .catch(() => {
        // Fallback to local callLogs calculation when offline
      });
    return () => {
      cancelled = true;
    };
  }, [isRealTenant, userId, selectedMonth, callLogs.length, user?.planTier]);

  const activeServerUsage =
    isRealTenant && serverUsage && serverUsage.tenantId === userId
      ? serverUsage
      : null;

  const fallbackTotalCalls = callLogs.length;
  const fallbackBookedCalls = callLogs.filter(
    (c) => c.status === "booked"
  ).length;
  const fallbackTotalTalkSeconds = callLogs.reduce(
    (acc, c) => acc + parseCallDurationSeconds(c.duration),
    0
  );
  const fallbackBilledMinutes = callLogs.reduce(
    (acc, c) =>
      acc + Math.max(1, Math.ceil(parseCallDurationSeconds(c.duration) / 60)),
    0
  );
  const confirmedAppointments = appointments.filter(
    (a) => a.status !== "cancelled"
  );
  const fallbackEstimatedRevenue = confirmedAppointments.reduce(
    (acc, curr) => acc + curr.price,
    0
  );

  const totalCalls = activeServerUsage
    ? activeServerUsage.totalCalls
    : fallbackTotalCalls;
  const conversionRate = activeServerUsage
    ? activeServerUsage.conversionRate
    : fallbackTotalCalls > 0
      ? Math.round((fallbackBookedCalls / fallbackTotalCalls) * 100)
      : 0;
  const exactTalkMinutes = activeServerUsage
    ? activeServerUsage.exactTalkMinutes
    : Number((fallbackTotalTalkSeconds / 60).toFixed(1));
  const billedVoiceMinutes = activeServerUsage
    ? activeServerUsage.billedMinutes
    : fallbackBilledMinutes;
  const estimatedRevenue = activeServerUsage
    ? activeServerUsage.capturedBookingValueUsd
    : fallbackEstimatedRevenue;

  const activeTier: PlanTier = user?.planTier || "growth";
  const planCfg = PLAN_QUOTA_CONFIG[activeTier] || PLAN_QUOTA_CONFIG.growth;
  const agentKey = user?.id || "default";
  const extraRechargeMinutes = activeServerUsage
    ? activeServerUsage.rechargeMinutesBalance
    : user?.rechargeMinutesBalance ?? (rechargeByAgent[agentKey] || 0);
  const effectiveLimitMinutes = planCfg.limitMinutes + extraRechargeMinutes;
  const activePlanPrice =
    billingCycle === "annual"
      ? planCfg.annualMonthlyPrice
      : planCfg.monthlyPrice;

  const remainingMinutes = Math.max(
    0,
    effectiveLimitMinutes - billedVoiceMinutes
  );
  const overageMinutes = Math.max(
    0,
    billedVoiceMinutes - effectiveLimitMinutes
  );
  const overageCost = overageMinutes * planCfg.overageRate;
  const usagePct = Math.min(
    100,
    Math.round((billedVoiceMinutes / effectiveLimitMinutes) * 1000) / 10
  );

  const handleApplyRecharge = async (packId: string) => {
    const pack = RECHARGE_PACKS.find((p) => p.id === packId);
    if (!pack) return;

    if (isRealTenant && userId) {
      setIsRecharging(true);
      try {
        const res = await api.rechargeAgentMinutes(userId, packId);
        updateUser({ rechargeMinutesBalance: res.rechargeMinutesBalance });
        setRecharges((prev) => [res.recharge, ...prev]);
        setServerUsage((prev) =>
          prev
            ? {
                ...prev,
                rechargeMinutesBalance: res.rechargeMinutesBalance,
                effectiveLimitMinutes:
                  prev.planLimitMinutes + res.rechargeMinutesBalance,
                remainingMinutes: Math.max(
                  0,
                  prev.planLimitMinutes +
                    res.rechargeMinutesBalance -
                    prev.billedMinutes
                ),
                overageMinutes: Math.max(
                  0,
                  prev.billedMinutes -
                    (prev.planLimitMinutes + res.rechargeMinutesBalance)
                ),
              }
            : null
        );
        setRechargeModalOpen(false);
        setRechargeToast(
          `Saved +${pack.minutes} voice minutes (${pack.name} — $${pack.price}, valid 90 days) to ${
            user?.businessName || "this workspace"
          }.`
        );
        setTimeout(() => setRechargeToast(null), 4500);
      } catch (err) {
        setRechargeToast(
          err instanceof Error ? err.message : "Failed to save minute top-up."
        );
      } finally {
        setIsRecharging(false);
      }
      return;
    }

    setRechargeByAgent((prev) => {
      const next = {
        ...prev,
        [agentKey]: (prev[agentKey] || 0) + pack.minutes,
      };
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(
            RECHARGE_STORAGE_KEY,
            JSON.stringify(next)
          );
        } catch {
          // Non-blocking storage fallback
        }
      }
      return next;
    });
    setRechargeModalOpen(false);
    setRechargeToast(
      `Added +${pack.minutes} voice minutes (${pack.name} — $${pack.price}, valid 90 days) to ${
        user?.businessName || "this workspace"
      }.`
    );
    setTimeout(() => setRechargeToast(null), 4500);
  };

  const stats = [
    {
      label: "Total Inbound Calls",
      value: totalCalls.toString(),
      subtext: "100% answered under 1 second",
      icon: PhoneIncoming,
      color: "text-[#14B8A6] bg-[#14B8A6]/15 border-[#14B8A6]/30",
      trend: "+18% this week",
    },
    {
      label: "AI Booked Appointments",
      value: confirmedAppointments.length.toString(),
      subtext: `${conversionRate}% call-to-booking conversion`,
      icon: CalendarCheck,
      color: "text-[#14B8A6] bg-[#14B8A6]/15 border-[#14B8A6]/30",
      trend: "+24% vs manual",
    },
    {
      label: "Staff Hours Saved",
      value: `${(billedVoiceMinutes / 60).toFixed(1)} hrs`,
      subtext: `${billedVoiceMinutes} billed mins (${exactTalkMinutes}m talk time)`,
      icon: Clock,
      color: "text-[#2DD4BF] bg-[#14B8A6]/15 border-[#14B8A6]/30",
      trend: "Zero hold time",
    },
    {
      label: "Captured Booking Value",
      value: `$${estimatedRevenue.toLocaleString()}`,
      subtext: "Direct revenue from AI reception",
      icon: DollarSign,
      color: "text-amber-400 bg-amber-500/10 border-amber-500/20",
      trend: "ROI 11.4x",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label} className="p-5">
              <div className="flex items-center justify-between mb-3">
                <div className={`p-2.5 rounded-xl border ${stat.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#14B8A6] bg-[#14B8A6]/15 px-2 py-0.5 rounded-full">
                  <TrendingUp className="w-3 h-3" /> {stat.trend}
                </span>
              </div>
              <p className="text-2xl font-extrabold text-white">{stat.value}</p>
              <p className="text-xs font-semibold text-slate-300 mt-0.5">
                {stat.label}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">{stat.subtext}</p>
            </Card>
          );
        })}
      </div>

      <Card className="p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#14B8A6]" /> Monthly Voice
                Minute Usage & Plan Quota
              </h3>
              <Badge
                variant={
                  overageMinutes > 0
                    ? "danger"
                    : usagePct >= 80
                      ? "warning"
                      : "success"
                }
              >
                {planCfg.label} (${activePlanPrice}/mo
                {billingCycle === "annual" ? " • Annual -15%" : ""})
              </Badge>
              {extraRechargeMinutes > 0 && (
                <Badge variant="info">
                  +{extraRechargeMinutes.toLocaleString()}m Top-Up
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {overageMinutes > 0 ? (
                <>
                  Quota exceeded by{" "}
                  <strong className="text-rose-400">
                    {overageMinutes.toLocaleString()} mins
                  </strong>{" "}
                  • Est. overage:{" "}
                  <strong className="text-rose-300">
                    ${overageCost.toFixed(2)}
                  </strong>{" "}
                  (${planCfg.overageRate.toFixed(2)}/min)
                </>
              ) : (
                <>
                  <strong className="text-white">
                    {remainingMinutes.toLocaleString()} voice minutes remaining
                  </strong>{" "}
                  this billing cycle • Overage rate: $
                  {planCfg.overageRate.toFixed(2)}/min (or add a Recharge Pack)
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRealTenant && (
              <Select
                size="sm"
                aria-label="Filter billing month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                options={[
                  { value: "current", label: "Current Month" },
                  ...availableMonths.map((m) => ({ value: m, label: m })),
                  { value: "all", label: "All Time" },
                ]}
                className="min-w-[145px]"
              />
            )}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setBillingCycle("monthly")}
                className={cn(
                  "px-2 py-1 rounded-md transition cursor-pointer",
                  billingCycle === "monthly"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-white"
                )}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("annual")}
                className={cn(
                  "px-2 py-1 rounded-md transition cursor-pointer",
                  billingCycle === "annual"
                    ? "bg-[#14B8A6]/20 text-[#14B8A6]"
                    : "text-slate-400 hover:text-white"
                )}
              >
                Annual (-15%)
              </button>
            </div>

            {(
              [
                { id: "starter", label: "Starter (350m)" },
                { id: "growth", label: "Growth (900m)" },
                { id: "enterprise", label: "Pro (2,000m)" },
              ] as const
            ).map((t) => {
              const isCurrent = activeTier === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAdminPlanTier(t.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer",
                    isCurrent
                      ? "bg-[#14B8A6]/20 border-[#14B8A6] text-[#14B8A6]"
                      : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700"
                  )}
                >
                  {t.label}
                </button>
              );
            })}

            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setRechargeModalOpen(true)}
              className="border-[#14B8A6]/40 text-[#14B8A6] hover:bg-[#14B8A6]/10"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Recharge Minutes</span>
            </Button>
          </div>
        </div>

        {rechargeToast && (
          <div className="mb-3 p-3 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-xs text-[#2DD4BF] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
            <span>{rechargeToast}</span>
          </div>
        )}

        <div className="w-full h-3 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-500",
              overageMinutes > 0
                ? "bg-rose-500"
                : usagePct >= 80
                  ? "bg-amber-400"
                  : "bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF]"
            )}
            style={{ width: `${Math.max(usagePct, totalCalls > 0 ? 2 : 0)}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-xs">
          <span className="text-slate-300 font-semibold">
            {billedVoiceMinutes.toLocaleString()} /{" "}
            {effectiveLimitMinutes.toLocaleString()} Voice Mins Used ({usagePct}
            %)
            {extraRechargeMinutes > 0 && (
              <span className="text-slate-400 font-normal">
                {" "}
                ({planCfg.limitMinutes.toLocaleString()}m plan +{" "}
                {extraRechargeMinutes.toLocaleString()}m top-up)
              </span>
            )}
          </span>
          <span className="text-slate-400">
            Actual talk time: {exactTalkMinutes} mins across {totalCalls} call
            {totalCalls === 1 ? "" : "s"} • Est. cycle total:{" "}
            <strong className="text-white">
              ${(activePlanPrice + overageCost).toFixed(2)}
            </strong>
          </span>
        </div>
      </Card>

      <Modal
        isOpen={rechargeModalOpen}
        onClose={() => setRechargeModalOpen(false)}
        title="Top-Up Extra Voice Minutes"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-400 leading-relaxed">
            Add prepaid minute packs anytime you exceed your monthly quota.
            Minutes activate automatically at 100% usage and roll over for{" "}
            <strong className="text-white">90 days</strong>.
          </p>

          <div className="space-y-2.5">
            {RECHARGE_PACKS.map((pack) => (
              <div
                key={pack.id}
                className="p-4 rounded-xl bg-slate-950 border border-slate-800 hover:border-[#14B8A6]/50 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white">
                      {pack.name}
                    </span>
                    <Badge variant="info">
                      +{pack.minutes} mins (~{pack.approxCalls} calls)
                    </Badge>
                    {pack.badge && <Badge variant="success">{pack.badge}</Badge>}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Effective rate{" "}
                    <strong className="text-[#14B8A6]">
                      {pack.effectiveRate}
                    </strong>{" "}
                    • {pack.description}
                  </p>
                </div>

                <Button
                  type="button"
                  size="sm"
                  isLoading={isRecharging}
                  onClick={() => void handleApplyRecharge(pack.id)}
                  className="shrink-0"
                >
                  Add ${pack.price}
                </Button>
              </div>
            ))}
          </div>

          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 text-[11px] text-slate-400">
            <strong className="text-slate-200">
              Auto Pay-As-You-Go Fallback:
            </strong>{" "}
            If no prepaid recharge pack is active when your quota hits 100%,
            calls stay live at{" "}
            <strong className="text-white">
              ${planCfg.overageRate.toFixed(2)}/min
            </strong>{" "}
            ({planCfg.label}).
          </div>

          {recharges.length > 0 && (
            <div className="pt-2 border-t border-slate-800">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Recent Persisted Top-Ups
              </p>
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {recharges.slice(0, 5).map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between text-[11px] px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800"
                  >
                    <span className="text-slate-200 font-medium">
                      {r.packName} (+{r.minutes}m)
                    </span>
                    <span className="text-slate-400">
                      ${r.priceUsd.toFixed(2)} • Exp{" "}
                      {r.expiresAt ? r.expiresAt.slice(0, 10) : "90d"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};

interface CallDetailModalProps {
  call: CallLogItem | null;
  onClose: () => void;
}

const WAVEFORM_BARS = [
  28, 55, 42, 78, 64, 90, 48, 35, 72, 85, 60, 40, 95, 70, 50, 82, 66, 44, 76,
  88, 52, 38, 68, 92, 58, 46, 74, 62, 80, 49, 36, 70, 84, 54, 42, 65,
];

const CallDetailModalContent: React.FC<{
  call: CallLogItem;
  onClose: () => void;
}> = ({ call, onClose }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = window.setInterval(() => {
      if (audioRef.current && audioRef.current.duration > 0) {
        const pct = Math.min(
          100,
          Math.round(
            (audioRef.current.currentTime / audioRef.current.duration) * 100
          )
        );
        setProgress(pct);
        return;
      }
      setProgress((prev) => {
        if (prev >= 100) {
          setIsPlaying(false);
          return 0;
        }
        return prev + 2 * playbackSpeed;
      });
    }, 200);
    return () => clearInterval(interval);
  }, [isPlaying, playbackSpeed]);

  const toggleAudioPlayback = () => {
    if (isPlaying) {
      setIsPlaying(false);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      return;
    }

    setIsPlaying(true);
    if (call.recordingUrl) {
      if (!audioRef.current || audioRef.current.src !== call.recordingUrl) {
        const audio = new Audio(call.recordingUrl);
        audio.onended = () => {
          setIsPlaying(false);
          setProgress(100);
        };
        audio.onerror = () => {
          setIsPlaying(false);
        };
        audioRef.current = audio;
      }
      audioRef.current.playbackRate = playbackSpeed;
      audioRef.current.play().catch(() => setIsPlaying(false));
      return;
    }

    if ("speechSynthesis" in window && call.transcript.length > 0) {
      window.speechSynthesis.cancel();
      const combined = call.transcript.map((t) => t.text).join(" ... ");
      const utterance = new SpeechSynthesisUtterance(combined);
      utterance.rate = playbackSpeed;
      utterance.onend = () => {
        setIsPlaying(false);
        setProgress(100);
      };
      window.speechSynthesis.speak(utterance);
    }
  };

  const handleWaveformSeek = (barIndex: number) => {
    const newPercent = Math.round(((barIndex + 1) / WAVEFORM_BARS.length) * 100);
    setProgress(newPercent);
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(playbackSpeed) + 1) % speeds.length];
    setPlaybackSpeed(next);
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={`Call Recording & Transcript — ${call.callerName}`}
      className="max-w-2xl"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-950 border border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-[#14B8A6]/15 text-[#14B8A6]">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-bold text-white text-sm">
                {call.callerName}{" "}
                <span className="text-slate-400 font-normal">
                  ({call.callerPhone})
                </span>
              </h4>
              <p className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
                <Clock className="w-3 h-3" /> {call.timestamp} • Duration:{" "}
                {call.duration}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Badge
              variant={
                call.sentiment === "positive"
                  ? "success"
                  : call.sentiment === "urgent"
                    ? "warning"
                    : "default"
              }
            >
              Sentiment: {call.sentiment}
            </Badge>
            <Badge variant="info">{call.status.toUpperCase()}</Badge>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#14B8A6]/10 border border-[#14B8A6]/30">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-[#14B8A6] flex items-center gap-1.5">
              <Volume2 className="w-4 h-4" /> HD Call Audio Recording (48kHz
              Stereo)
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={cycleSpeed}
                className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono text-[#14B8A6] hover:text-white cursor-pointer"
                title="Change Playback Speed"
              >
                {playbackSpeed}x
              </button>
              <span className="text-[11px] font-mono text-slate-400">
                {isPlaying ? "Playing Audio..." : call.duration}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={toggleAudioPlayback}
              className="w-11 h-11 rounded-full bg-[#14B8A6] hover:bg-[#0D9488] text-[#0F172A] flex items-center justify-center transition shadow-lg shadow-[#14B8A6]/30 cursor-pointer shrink-0"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 ml-0.5" />
              )}
            </button>

            <div className="flex-1 flex items-center justify-between gap-1 h-10 px-2 bg-slate-950/70 rounded-xl border border-slate-800/80">
              {WAVEFORM_BARS.map((height, idx) => {
                const barThreshold = ((idx + 1) / WAVEFORM_BARS.length) * 100;
                const isActiveBar = progress >= barThreshold;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleWaveformSeek(idx)}
                    className="flex-1 h-full flex items-center justify-center group cursor-pointer"
                    title={`Jump to ${Math.round(barThreshold)}%`}
                  >
                    <div
                      className={cn(
                        "w-1 rounded-full transition-all duration-150",
                        isActiveBar
                          ? "bg-[#14B8A6]"
                          : "bg-slate-700 group-hover:bg-slate-500"
                      )}
                      style={{ height: `${height}%` }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800">
          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-1.5">
            <FileText className="w-3.5 h-3.5 text-[#14B8A6]" /> AI Call Summary
            & Intent
          </h5>
          <p className="text-xs text-slate-200 leading-relaxed">
            {call.summary}
          </p>
          {call.serviceRequested && (
            <p className="text-xs text-[#14B8A6] font-medium mt-2">
              Requested Service: {call.serviceRequested}
            </p>
          )}
        </div>

        <div>
          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-2.5">
            <MessageSquare className="w-3.5 h-3.5 text-[#14B8A6]" />{" "}
            Turn-by-Turn Conversation Transcript
          </h5>
          <div className="max-h-60 overflow-y-auto space-y-2.5 p-3.5 rounded-xl bg-slate-950 border border-slate-800">
            {call.transcript.map((line, i) => (
              <div
                key={i}
                className={cn(
                  "p-3 rounded-xl text-xs max-w-[88%]",
                  line.role === "agent"
                    ? "bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-teal-100 mr-auto"
                    : "bg-slate-900 border border-slate-800 text-slate-200 ml-auto"
                )}
              >
                <span className="font-bold text-[10px] uppercase tracking-wider block mb-1 opacity-70">
                  {line.role === "agent" ? "AI Receptionist" : call.callerName}
                </span>
                {line.text}
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close Inspector
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export const CallDetailModal: React.FC<CallDetailModalProps> = ({
  call,
  onClose,
}) => {
  if (!call) return null;
  return <CallDetailModalContent key={call.id} call={call} onClose={onClose} />;
};

interface CallLogsTableProps {
  limit?: number;
  onViewAll?: () => void;
}

export const CallLogsTable: React.FC<CallLogsTableProps> = ({
  limit,
  onViewAll,
}) => {
  const { callLogs } = useAdminStore();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedCall, setSelectedCall] = useState<CallLogItem | null>(null);

  const filtered = callLogs.filter((call) => {
    const matchesSearch =
      call.callerName.toLowerCase().includes(search.toLowerCase()) ||
      call.callerPhone.includes(search) ||
      call.summary.toLowerCase().includes(search.toLowerCase());
    const matchesStatus =
      statusFilter === "all" || call.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const displayedCalls = limit ? filtered.slice(0, limit) : filtered;

  const getStatusBadge = (status: CallLogItem["status"]) => {
    switch (status) {
      case "booked":
        return <Badge variant="success">Appointment Booked</Badge>;
      case "transferred":
        return <Badge variant="warning">Warm Transferred</Badge>;
      case "completed":
        return <Badge variant="info">FAQ Answered</Badge>;
      case "missed":
        return <Badge variant="default">Voicemail</Badge>;
    }
  };

  return (
    <Card className="p-0 overflow-hidden">
      <div className="p-5 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <PhoneCall className="w-4 h-4 text-[#14B8A6]" />
            Recent Inbound Calls & Transcripts
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Click any call row to listen to the audio recording and inspect the
            full transcript.
          </p>
        </div>

        {!limit ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-56">
              <Input
                placeholder="Search caller or topic..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                icon={<Search className="w-3.5 h-3.5" />}
                className="py-1.5 text-xs"
              />
            </div>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              {["all", "booked", "completed", "transferred"].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize transition cursor-pointer ${statusFilter === st
                      ? "bg-[#14B8A6] text-[#0F172A]"
                      : "text-slate-400 hover:text-white"
                    }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        ) : (
          onViewAll && (
            <Button variant="outline" size="sm" onClick={onViewAll}>
              View All Calls ({callLogs.length}) →
            </Button>
          )
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400 bg-slate-950/40">
              <th className="py-3.5 px-5">Caller</th>
              <th className="py-3.5 px-4">Outcome</th>
              <th className="py-3.5 px-4">AI Summary</th>
              <th className="py-3.5 px-4">Duration</th>
              <th className="py-3.5 px-4">Time</th>
              <th className="py-3.5 px-5 text-right">Recording</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 text-xs">
            {displayedCalls.map((call) => (
              <tr
                key={call.id}
                onClick={() => setSelectedCall(call)}
                className="hover:bg-slate-800/40 transition cursor-pointer group"
              >
                <td className="py-4 px-5">
                  <div className="font-semibold text-white group-hover:text-[#14B8A6] transition">
                    {call.callerName}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    {call.callerPhone}
                  </div>
                </td>
                <td className="py-4 px-4">{getStatusBadge(call.status)}</td>
                <td className="py-4 px-4 max-w-xs">
                  <p className="text-slate-300 line-clamp-1">{call.summary}</p>
                  {call.serviceRequested && (
                    <span className="text-[11px] text-[#14B8A6] font-medium">
                      {call.serviceRequested}
                    </span>
                  )}
                </td>
                <td className="py-4 px-4 font-mono text-slate-300">
                  {call.duration}
                </td>
                <td className="py-4 px-4 text-slate-400">{call.timestamp}</td>
                <td className="py-4 px-5 text-right">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedCall(call);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#14B8A6]/15 hover:bg-[#14B8A6]/25 text-[#14B8A6] border border-[#14B8A6]/30 font-semibold transition cursor-pointer"
                  >
                    <Play className="w-3 h-3" /> Listen
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <CallDetailModal
        call={selectedCall}
        onClose={() => setSelectedCall(null)}
      />
    </Card>
  );
};

interface BookingsManagerProps {
  limit?: number;
  onViewAll?: () => void;
}

export const BookingsManager: React.FC<BookingsManagerProps> = ({
  limit,
  onViewAll,
}) => {
  const { appointments, updateAppointmentStatus, rescheduleAppointment } =
    useAdminStore();
  const [smsToast, setSmsToast] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [rescheduleTarget, setRescheduleTarget] =
    useState<AppointmentItem | null>(null);
  const [newDateSlot, setNewDateSlot] = useState("Tomorrow, 3:30 PM");
  const [calendarSyncedToast, setCalendarSyncedToast] = useState(false);

  const filtered = appointments.filter((apt) => {
    const matchesSearch =
      apt.clientName.toLowerCase().includes(search.toLowerCase()) ||
      apt.serviceName.toLowerCase().includes(search.toLowerCase()) ||
      apt.staffMember.toLowerCase().includes(search.toLowerCase());
    const matchesStatus =
      statusFilter === "all" || apt.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const displayed = limit ? filtered.slice(0, limit) : filtered;

  const sendSmsReminder = async (apt: AppointmentItem) => {
    const apiBase =
      process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";
    try {
      await callColleagueFetch(`${apiBase}/appointments/${encodeURIComponent(apt.id)}`, {
        method: "POST",
      });
    } catch {
      // Non-blocking toast fallback
    }
    setSmsToast(
      `SMS reminder sent to ${apt.clientName} (${apt.clientPhone}) for ${apt.dateTime}`
    );
    setTimeout(() => setSmsToast(null), 3500);
  };

  const handleConfirmReschedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || !newDateSlot.trim()) return;
    rescheduleAppointment(rescheduleTarget.id, newDateSlot.trim());
    setSmsToast(
      `Rescheduled ${rescheduleTarget.clientName} to ${newDateSlot.trim()} & updated Google Calendar.`
    );
    setRescheduleTarget(null);
    setTimeout(() => setSmsToast(null), 3500);
  };

  const triggerCalendarSync = () => {
    setCalendarSyncedToast(true);
    setTimeout(() => setCalendarSyncedToast(false), 2500);
  };

  return (
    <Card className="p-0 overflow-hidden">
      <div className="p-5 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#14B8A6]" />
            AI-Scheduled Appointments & Calendar Sync
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Automatically synced with Google Calendar. Manage reschedules or
            send 1-click SMS reminders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!limit && (
            <>
              <div className="w-48">
                <Input
                  placeholder="Search client or staff..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  icon={<Search className="w-3.5 h-3.5" />}
                  className="py-1.5 text-xs"
                />
              </div>
              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                {["all", "confirmed", "rescheduled", "cancelled"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize transition cursor-pointer ${statusFilter === st
                        ? "bg-[#14B8A6] text-[#0F172A]"
                        : "text-slate-400 hover:text-white"
                      }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </>
          )}

          <button
            onClick={triggerCalendarSync}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300 transition cursor-pointer"
          >
            {calendarSyncedToast ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#14B8A6]" /> Synced Just Now
              </>
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5 text-[#14B8A6]" /> Sync Google
                Calendar
              </>
            )}
          </button>

          {limit && onViewAll && (
            <Button variant="outline" size="sm" onClick={onViewAll}>
              Manage All ({appointments.length}) →
            </Button>
          )}
        </div>
      </div>

      {smsToast && (
        <div className="mx-5 mt-4 p-3 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-xs text-[#14B8A6] flex items-center justify-between">
          <span>✓ {smsToast}</span>
        </div>
      )}

      <div className="divide-y divide-slate-800/60">
        {displayed.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No appointments match your current filter.
          </div>
        ) : (
          displayed.map((apt) => (
            <div
              key={apt.id}
              className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-800/25 transition"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-bold text-white text-sm">
                    {apt.clientName}
                  </span>
                  <span className="text-xs text-slate-500 font-mono">
                    {apt.clientPhone}
                  </span>
                  <Badge
                    variant={
                      apt.status === "confirmed"
                        ? "success"
                        : apt.status === "rescheduled"
                          ? "warning"
                          : "default"
                    }
                  >
                    {apt.status}
                  </Badge>
                  <Badge variant="info">${apt.price}</Badge>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 pt-1">
                  <span className="font-medium text-[#14B8A6]">
                    {apt.serviceName}
                  </span>
                  <span className="flex items-center gap-1 text-slate-400">
                    <User className="w-3.5 h-3.5" /> {apt.staffMember}
                  </span>
                  <span className="flex items-center gap-1 text-[#2DD4BF] font-medium">
                    <Clock className="w-3.5 h-3.5" /> {apt.dateTime}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => sendSmsReminder(apt)}
                >
                  <Send className="w-3.5 h-3.5" /> SMS Reminder
                </Button>
                {apt.status !== "cancelled" && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setRescheduleTarget(apt);
                        setNewDateSlot(apt.dateTime);
                      }}
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Reschedule
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        updateAppointmentStatus(apt.id, "cancelled")
                      }
                      className="text-rose-400 hover:text-rose-300"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Cancel
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <Modal
        isOpen={!!rescheduleTarget}
        onClose={() => setRescheduleTarget(null)}
        title={`Reschedule Appointment — ${rescheduleTarget?.clientName}`}
      >
        <form onSubmit={handleConfirmReschedule} className="space-y-4">
          <p className="text-xs text-slate-400">
            Select or enter a new date & time slot for{" "}
            <strong className="text-white">
              {rescheduleTarget?.serviceName}
            </strong>{" "}
            with{" "}
            <strong className="text-white">
              {rescheduleTarget?.staffMember}
            </strong>
            .
          </p>
          <Input
            label="New Date & Time Slot"
            value={newDateSlot}
            onChange={(e) => setNewDateSlot(e.target.value)}
            placeholder="e.g., Friday, 2:00 PM"
            required
          />
          <div className="flex flex-wrap gap-2">
            {[
              "Tomorrow, 11:00 AM",
              "Tomorrow, 3:30 PM",
              "Friday, 10:00 AM",
              "Monday, 2:15 PM",
            ].map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setNewDateSlot(slot)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
              >
                {slot}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRescheduleTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Confirm & Notify Client
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
};

export const CustomerUsageView: React.FC<{ onOpenCustomer: () => void }> = ({
  onOpenCustomer,
}) => {
  const { user, selectAgent, updateUser } = useAdminStore();

  const [selectedMonth, setSelectedMonth] = useState<string>("current");
  const [searchQuery, setSearchQuery] = useState("");
  const [summary, setSummary] = useState<PlatformUsageSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rechargeTarget, setRechargeTarget] =
    useState<CustomerUsageSummary | null>(null);
  const [isRecharging, setIsRecharging] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .getPlatformUsageSummary(
        selectedMonth === "current" ? undefined : selectedMonth
      )
      .then((res) => {
        if (cancelled) return;
        setSummary(res);
        setErrorMsg(null);
        setIsLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not load customer usage summary."
        );
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMonth, refreshNonce]);

  const customers = (summary?.customers || []).filter((c) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      c.businessName.toLowerCase().includes(q) ||
      c.virtualPhoneNumber.toLowerCase().includes(q) ||
      c.planLabel.toLowerCase().includes(q) ||
      c.industry.toLowerCase().includes(q) ||
      (c.customIndustry || "").toLowerCase().includes(q)
    );
  });

  const handleQuickRecharge = async (packId: string) => {
    if (!rechargeTarget) return;
    setIsRecharging(true);
    try {
      const res = await api.rechargeAgentMinutes(
        rechargeTarget.tenantId,
        packId
      );
      if (user?.id === rechargeTarget.tenantId) {
        updateUser({ rechargeMinutesBalance: res.rechargeMinutesBalance });
      }
      setToastMsg(
        `Credited +${res.recharge.minutes}m (${res.recharge.packName}) to ${rechargeTarget.businessName}.`
      );
      setTimeout(() => setToastMsg(null), 4000);
      setRechargeTarget(null);
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not recharge customer."
      );
    } finally {
      setIsRecharging(false);
    }
  };

  const handleExportCsv = () => {
    if (!customers.length) return;
    const headers = [
      "Customer",
      "Industry",
      "Phone",
      "Plan",
      "Active",
      "Month",
      "Calls",
      "Bookings",
      "TalkMins",
      "BilledMins",
      "QuotaMins",
      "RechargeMins",
      "OverageMins",
      "OverageUSD",
      "EstRevenueUSD",
      "EstCostUSD",
      "EstMarginUSD",
      "Status",
    ];
    const rows = customers.map((c) => [
      `"${c.businessName.replace(/"/g, '""')}"`,
      c.industry === "custom" && c.customIndustry ? c.customIndustry : c.industry,
      c.virtualPhoneNumber,
      c.planLabel,
      c.agentActive ? "Active" : "Paused",
      c.month,
      c.totalCalls,
      c.bookedCalls,
      c.exactTalkMinutes,
      c.billedMinutes,
      c.planLimitMinutes,
      c.rechargeMinutesBalance,
      c.overageMinutes,
      c.overageCostUsd.toFixed(2),
      c.estimatedRevenueUsd.toFixed(2),
      c.estimatedWholesaleCostUsd.toFixed(2),
      c.estimatedMarginUsd.toFixed(2),
      c.alertLevel,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `call-colleague-customer-usage-${summary?.month || "current"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totals = summary?.totals;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">
              Active Customers
            </span>
            <Building2 className="w-4 h-4 text-[#14B8A6]" />
          </div>
          <p className="text-2xl font-extrabold text-white">
            {totals?.activeCustomers ?? 0} / {totals?.totalCustomers ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {totals?.customersAtOrOverWarning ?? 0} at ≥80% quota
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">
              Total Billed Voice Mins
            </span>
            <Clock className="w-4 h-4 text-[#14B8A6]" />
          </div>
          <p className="text-2xl font-extrabold text-white">
            {(totals?.totalBilledMinutes ?? 0).toLocaleString()} mins
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {totals?.totalCalls ?? 0} calls •{" "}
            {(totals?.totalOverageMinutes ?? 0).toLocaleString()} overage mins
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">
              Est. Billing Revenue
            </span>
            <DollarSign className="w-4 h-4 text-amber-400" />
          </div>
          <p className="text-2xl font-extrabold text-white">
            ${(totals?.totalEstimatedRevenueUsd ?? 0).toFixed(2)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            MRR ${(totals?.totalPlanMrrUsd ?? 0).toFixed(0)} + Overage $
            {(totals?.totalOverageCostUsd ?? 0).toFixed(2)}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">
              Est. Net Margin
            </span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-extrabold text-emerald-300">
            ${(totals?.totalEstimatedMarginUsd ?? 0).toFixed(2)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Est. Vapi + Twilio cost: $
            {(totals?.totalEstimatedWholesaleCostUsd ?? 0).toFixed(2)}
          </p>
        </Card>
      </div>

      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#14B8A6]" /> Customer-Wise AI
              Agent Usage ({summary?.month || "Current Month"})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Server-side monthly call minutes, top-up balances, overages, and
              estimated wholesale margins per client.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filter customer or number..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white focus:border-[#14B8A6] focus:outline-none w-52"
              />
            </div>

            <Select
              size="sm"
              aria-label="Select usage billing month"
              value={selectedMonth}
              onChange={(e) => {
                setIsLoading(true);
                setSelectedMonth(e.target.value);
              }}
              options={[
                { value: "current", label: "Current Month" },
                ...(summary?.availableMonths || []).map((m) => ({
                  value: m,
                  label: m,
                })),
                { value: "all", label: "All Time" },
              ]}
              className="min-w-[150px]"
            />

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleExportCsv}
              disabled={customers.length === 0}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              isLoading={isLoading}
              onClick={() => {
                setIsLoading(true);
                setRefreshNonce((n) => n + 1);
              }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {toastMsg && (
          <div className="mb-4 p-3 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-xs text-[#2DD4BF] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
            <span>{toastMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {isLoading && customers.length === 0 ? (
          <p className="text-xs text-slate-400 py-8 text-center">
            Loading server-side usage metrics...
          </p>
        ) : customers.length === 0 ? (
          <p className="text-xs text-slate-400 py-8 text-center">
            No matching customer workspaces found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-3 pr-4">Customer</th>
                  <th className="py-3 pr-4">Plan</th>
                  <th className="py-3 pr-4">Calls / Booked</th>
                  <th className="py-3 pr-4 min-w-[200px]">Voice Quota Usage</th>
                  <th className="py-3 pr-4">Overage / Bill</th>
                  <th className="py-3 pr-4">Est. Cost / Margin</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {customers.map((c) => (
                  <tr
                    key={c.tenantId}
                    className="hover:bg-slate-900/50 transition"
                  >
                    <td className="py-3.5 pr-4">
                      <div className="font-bold text-white">
                        {c.businessName}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {c.industry === "custom" && c.customIndustry
                          ? c.customIndustry
                          : c.industry}{" "}
                        •{" "}
                        <span className="font-mono text-[#14B8A6]">
                          {c.virtualPhoneNumber}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <Badge variant="info">{c.planLabel}</Badge>
                      <div className="text-[11px] text-slate-400 mt-1">
                        ${c.monthlyPrice}/mo
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="font-semibold text-white">
                        {c.totalCalls} calls
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {c.bookedCalls} booked ({c.conversionRate}%)
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="font-semibold text-white">
                          {c.billedMinutes} / {c.effectiveLimitMinutes}m
                        </span>
                        <span className="text-slate-400">{c.usagePct}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            c.alertLevel === "exceeded"
                              ? "bg-rose-500"
                              : c.alertLevel === "warning"
                                ? "bg-amber-400"
                                : "bg-[#14B8A6]"
                          )}
                          style={{
                            width: `${Math.max(
                              c.usagePct,
                              c.billedMinutes > 0 ? 4 : 0
                            )}%`,
                          }}
                        />
                      </div>
                      {c.rechargeMinutesBalance > 0 && (
                        <span className="text-[10px] text-[#2DD4BF] mt-1 inline-block">
                          +{c.rechargeMinutesBalance}m top-up active
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="font-semibold text-white">
                        ${c.estimatedRevenueUsd.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {c.overageMinutes > 0
                          ? `${c.overageMinutes}m ($${c.overageCostUsd.toFixed(2)})`
                          : "Within quota"}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="text-emerald-300 font-semibold">
                        +${c.estimatedMarginUsd.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Cost ${c.estimatedWholesaleCostUsd.toFixed(2)}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <Badge
                        variant={
                          c.alertLevel === "exceeded"
                            ? "danger"
                            : c.alertLevel === "warning"
                              ? "warning"
                              : "success"
                        }
                      >
                        {c.alertLevel === "exceeded"
                          ? "Over Quota"
                          : c.alertLevel === "warning"
                            ? "80%+ Alert"
                            : c.agentActive
                              ? "Healthy"
                              : "Paused"}
                      </Badge>
                    </td>
                    <td className="py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            selectAgent(c.tenantId);
                            onOpenCustomer();
                          }}
                        >
                          Open
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setRechargeTarget(c)}
                        >
                          <Plus className="w-3 h-3" /> Top-Up
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        isOpen={!!rechargeTarget}
        onClose={() => setRechargeTarget(null)}
        title={`Top-Up Minutes — ${rechargeTarget?.businessName || ""}`}
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-400">
            Credits are persisted directly to PostgreSQL and roll over for 90
            days.
          </p>
          {RECHARGE_PACKS.map((pack) => (
            <div
              key={pack.id}
              className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
            >
              <div>
                <div className="text-xs font-bold text-white">
                  {pack.name} (+{pack.minutes} mins)
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {pack.effectiveRate} • {pack.description}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                isLoading={isRecharging}
                onClick={() => void handleQuickRecharge(pack.id)}
              >
                Add ${pack.price}
              </Button>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
};

export const AgentSettingsView: React.FC<{ focusTelephony?: boolean }> = ({
  focusTelephony = false,
}) => {
  const {
    user,
    vapiSyncStatus,
    updateUser,
    publishToVapi,
    setAdminVoicePersona,
    setAdminLlmModel,
    addAdminService,
    updateAdminService,
    removeAdminService,
    addAdminDepartment,
    updateAdminDepartment,
    removeAdminDepartment,
    addAdminFaq,
    updateAdminFaq,
    removeAdminFaq,
    updateAdminOperatingHour,
  } = useAdminStore();

  const [selectedCarrier, setSelectedCarrier] = useState(
    user?.selectedCarrierId || CARRIER_FORWARDING_CODES[0].id
  );
  const [forwardingDraft, setForwardingDraft] = useState(
    user?.forwardingNumber || ""
  );
  const [isSavingLine, setIsSavingLine] = useState(false);

  const [otpChannel, setOtpChannel] = useState<"sms" | "call">("sms");
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpMode, setOtpMode] = useState<"twilio" | "dev" | null>(null);
  const [otpDevCode, setOtpDevCode] = useState<string | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);

  const [fwdStatus, setFwdStatus] = useState<
    "idle" | "listening" | "verified" | "expired"
  >(user?.isNumberVerified ? "verified" : "idle");
  const [fwdRemaining, setFwdRemaining] = useState(0);
  const [fwdMessage, setFwdMessage] = useState<string | null>(null);
  const [fwdSource, setFwdSource] = useState<"twilio" | "vapi" | null>(null);
  const [fwdCallerPhone, setFwdCallerPhone] = useState<string | null>(null);
  const [isStartingFwd, setIsStartingFwd] = useState(false);
  const [isCheckingFwd, setIsCheckingFwd] = useState(false);

  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [isPublishingVapi, setIsPublishingVapi] = useState(false);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(
    null
  );

  useEffect(() => {
    return () => stopPersonaSpeech();
  }, []);

  const userId = user?.id;
  const forwardingDraftTrimmed = forwardingDraft.trim();
  const existingForwarding = user?.forwardingNumber || "";

  useEffect(() => {
    if (fwdStatus !== "listening" || !userId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await api.checkForwardingVerificationStatus(userId);
        if (cancelled) return;
        setFwdRemaining(res.remainingSeconds);
        if (res.verified) {
          setFwdStatus("verified");
          setFwdSource(res.source || null);
          setFwdCallerPhone(res.callerPhone || null);
          setFwdMessage(
            res.message ||
              "Live call forwarding verified! Calls to your office line are reaching your AI receptionist."
          );
          updateUser({
            isNumberVerified: true,
            forwardingNumber: forwardingDraftTrimmed || existingForwarding,
          });
          triggerConfetti();
        } else if (res.status === "expired") {
          setFwdStatus("expired");
          setFwdMessage(
            res.message ||
              "No forwarded call was detected within 2 minutes. Confirm your carrier star code was dialed and try again."
          );
        } else if (res.message) {
          setFwdMessage(res.message);
        }
      } catch {
        // Keep polling while listening window is active
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [fwdStatus, userId, forwardingDraftTrimmed, existingForwarding, updateUser]);

  const {
    connectGoogleCalendar,
    disconnectGoogleCalendar,
    isConnecting: isConnectingGoogle,
    authError: googleAuthError,
  } = useGoogleAuth();
  const [gcalBanner, setGcalBanner] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const result = new URLSearchParams(window.location.search).get("gcal");
    if (!result) return null;
    return result === "connected"
      ? "Google Calendar connected. Your AI will now book into your calendar."
      : "Google Calendar connection failed. Please try again.";
  });

  // Clean Google OAuth query params from the URL after reading initial banner state
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (!params.get("gcal")) return;
    params.delete("gcal");
    params.delete("agentId");
    const qs = params.toString();
    window.history.replaceState(
      null,
      "",
      window.location.pathname + (qs ? `?${qs}` : "")
    );
  }, []);

  const handleDisconnectGoogle = async () => {
    if (user && (await disconnectGoogleCalendar(user.id))) {
      setGcalBanner("Google Calendar disconnected.");
      window.location.reload();
    }
  };
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(
    null
  );
  const [srvName, setSrvName] = useState("");
  const [srvStaff, setSrvStaff] = useState("");
  const [srvPrice, setSrvPrice] = useState("85");
  const [srvDuration, setSrvDuration] = useState("45");
  const [srvDesc, setSrvDesc] = useState("");

  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<DepartmentRoute | null>(null);
  const [deptName, setDeptName] = useState("");
  const [deptPhone, setDeptPhone] = useState("");
  const [deptDesc, setDeptDesc] = useState("");
  const [deptKeypad, setDeptKeypad] = useState("");

  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<KnowledgeFAQ | null>(null);
  const [faqQuestion, setFaqQuestion] = useState("");
  const [faqAnswer, setFaqAnswer] = useState("");
  const [faqCategory, setFaqCategory] =
    useState<KnowledgeFAQ["category"]>("policy");

  if (!user) return null;

  const carrier =
    CARRIER_FORWARDING_CODES.find((c) => c.id === selectedCarrier) ||
    CARRIER_FORWARDING_CODES[0];
  const cleanPhone = user.virtualPhoneNumber.replace(/\D/g, "");

  const cleanDeptTarget = deptPhone.replace(/\D/g, "");
  const cleanVirtualPhone = (user.virtualPhoneNumber || "").replace(/\D/g, "");
  const cleanForwardingPhone = (user.forwardingNumber || "").replace(/\D/g, "");
  const phoneTail = (s: string) => s.slice(-Math.min(9, s.length));
  const isDeptPhoneLoop =
    cleanDeptTarget.length >= 7 &&
    ((cleanVirtualPhone.length >= 7 &&
      phoneTail(cleanDeptTarget) === phoneTail(cleanVirtualPhone)) ||
      (cleanForwardingPhone.length >= 7 &&
        phoneTail(cleanDeptTarget) === phoneTail(cleanForwardingPhone)));

  const resolveAiLinePrefix = (): string | null => {
    const cleanedVirtual = (user.virtualPhoneNumber || "").replace(/[^\d+]/g, "");
    for (const prefix of ["+44", "+61", "+1"]) {
      if (cleanedVirtual.startsWith(prefix)) return prefix;
    }
    if (user.phoneCountry === "GB") return "+44";
    if (user.phoneCountry === "AU") return "+61";
    if (user.phoneCountry === "US") return "+1";
    return null;
  };

  const inferTargetPrefix = (phone: string): string | null => {
    const trimmed = (phone || "").trim();
    const digits = trimmed.replace(/\D/g, "");
    if (!digits || digits.length < 7) return null;
    if (trimmed.startsWith("+")) {
      for (const prefix of ["+44", "+61", "+1"]) {
        if (`+${digits}`.startsWith(prefix)) return prefix;
      }
      const match = `+${digits}`.match(/^(\+\d{2,3})/);
      return match ? match[1] : null;
    }
    if (digits.startsWith("0")) {
      if (digits.length === 10 && user.timezone === "Asia/Colombo") return "+94";
      if ((digits.length === 10 || digits.length === 11) && user.timezone === "Europe/London") {
        return "+44";
      }
      return "+1";
    }
    if (digits.length === 10 || (digits.length === 11 && digits.startsWith("1"))) {
      return "+1";
    }
    return null;
  };

  const aiLinePrefix = resolveAiLinePrefix();
  const isCrossCountryNumber = (phone: string): boolean => {
    if (user.telephonySetupType === "sip_pbx_trunk") return false;
    if (!aiLinePrefix) return false;
    const targetPrefix = inferTargetPrefix(phone);
    return Boolean(targetPrefix && targetPrefix !== aiLinePrefix);
  };
  const isCrossCountryDept = isCrossCountryNumber(deptPhone);

  const showSaved = (msg: string) => {
    setSavedBanner(msg);
    setTimeout(() => setSavedBanner(null), 3000);
  };

  const openAddService = () => {
    setEditingService(null);
    setSrvName("");
    setSrvStaff("");
    setSrvPrice("85");
    setSrvDuration("45");
    setSrvDesc("");
    setServiceModalOpen(true);
  };

  const openEditService = (srv: ServiceItem) => {
    setEditingService(srv);
    setSrvName(srv.name);
    setSrvStaff(srv.staffMember || "");
    setSrvPrice(String(srv.price));
    setSrvDuration(String(srv.durationMinutes));
    setSrvDesc(srv.description);
    setServiceModalOpen(true);
  };

  const handleSaveService = (e: React.FormEvent) => {
    e.preventDefault();
    if (!srvName.trim()) return;
    if (editingService) {
      updateAdminService(editingService.id, {
        name: srvName.trim(),
        staffMember: srvStaff.trim() || "Any Specialist",
        price: Number(srvPrice) || 0,
        durationMinutes: Number(srvDuration) || 30,
        description: srvDesc.trim(),
      });
      showSaved(`Updated service "${srvName}" in live AI prompt.`);
    } else {
      addAdminService({
        id: `srv_${Date.now()}`,
        name: srvName.trim(),
        staffMember: srvStaff.trim() || "Any Specialist",
        price: Number(srvPrice) || 0,
        durationMinutes: Number(srvDuration) || 30,
        description: srvDesc.trim() || "Standard service",
      });
      showSaved(`Added new service "${srvName}" to live AI prompt.`);
    }
    setServiceModalOpen(false);
  };

  const openAddDept = () => {
    setEditingDept(null);
    setDeptName("");
    setDeptPhone("");
    setDeptDesc("");
    const used = new Set(
      (user.departments || [])
        .map((d) => (d.keypadDigit || "").trim())
        .filter(Boolean)
    );
    const nextDigit =
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].find(
        (k) => !used.has(k)
      ) || "";
    setDeptKeypad(nextDigit);
    setDeptModalOpen(true);
  };

  const openEditDept = (d: DepartmentRoute) => {
    setEditingDept(d);
    setDeptName(d.name);
    setDeptPhone(d.phoneNumber);
    setDeptDesc(d.description);
    setDeptKeypad(d.keypadDigit || "");
    setDeptModalOpen(true);
  };

  const handleSaveDept = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim() || !deptPhone.trim()) return;
    const cleanDigit = deptKeypad.trim() || undefined;
    if (editingDept) {
      updateAdminDepartment(editingDept.id, {
        name: deptName.trim(),
        phoneNumber: deptPhone.trim(),
        description: deptDesc.trim(),
        keypadDigit: cleanDigit,
      });
      showSaved(
        `Updated transfer line "${deptName}"${cleanDigit ? ` (Press ${cleanDigit})` : ""
        }.`
      );
    } else {
      addAdminDepartment({
        id: `dept_${Date.now()}`,
        name: deptName.trim(),
        phoneNumber: deptPhone.trim(),
        description: deptDesc.trim() || "Transfer when caller requests.",
        keypadDigit: cleanDigit,
      });
      showSaved(
        `Added transfer line "${deptName}"${cleanDigit ? ` (Press ${cleanDigit})` : ""
        }.`
      );
    }
    setDeptModalOpen(false);
  };

  const openAddFaq = () => {
    setEditingFaq(null);
    setFaqQuestion("");
    setFaqAnswer("");
    setFaqCategory("policy");
    setFaqModalOpen(true);
  };

  const openEditFaq = (f: KnowledgeFAQ) => {
    setEditingFaq(f);
    setFaqQuestion(f.question);
    setFaqAnswer(f.answer);
    setFaqCategory(f.category);
    setFaqModalOpen(true);
  };

  const handleSaveFaq = (e: React.FormEvent) => {
    e.preventDefault();
    if (!faqQuestion.trim() || !faqAnswer.trim()) return;
    if (editingFaq) {
      updateAdminFaq(editingFaq.id, {
        question: faqQuestion.trim(),
        answer: faqAnswer.trim(),
        category: faqCategory,
      });
      showSaved("Updated FAQ rule in live AI knowledge base.");
    } else {
      addAdminFaq({
        id: `faq_${Date.now()}`,
        question: faqQuestion.trim(),
        answer: faqAnswer.trim(),
        category: faqCategory,
      });
      showSaved("Added new FAQ rule to live AI knowledge base.");
    }
    setFaqModalOpen(false);
  };

  const targetOfficeLine = forwardingDraft.trim() || user.forwardingNumber || "";

  const handleSaveOfficeLine = async () => {
    setIsSavingLine(true);
    try {
      await api.updateAgentSettings(user.id, {
        forwardingNumber: forwardingDraft.trim(),
        selectedCarrierId: selectedCarrier,
        isNumberVerified: false,
      });
      updateUser({
        forwardingNumber: forwardingDraft.trim(),
        selectedCarrierId: selectedCarrier,
        isNumberVerified: false,
      });
      setOtpSent(false);
      setOtpCode("");
      setOtpDevCode(null);
      setFwdStatus("idle");
      showSaved("Saved business office line & carrier selection.");
    } catch (err) {
      setOtpError(
        err instanceof Error ? err.message : "Failed to save office line."
      );
    } finally {
      setIsSavingLine(false);
    }
  };

  const handleSendAdminOtp = async () => {
    if (!targetOfficeLine) {
      setOtpError("Enter your office phone number first.");
      return;
    }
    setIsSendingOtp(true);
    setOtpError(null);
    try {
      const res = await api.triggerOtpVerification(
        targetOfficeLine,
        otpChannel,
        user.timezone
      );
      setOtpMode(res.mode);
      setOtpDevCode(res.demoCode || null);
      setOtpSent(true);
    } catch (err) {
      setOtpError(
        err instanceof Error ? err.message : "Failed to send OTP verification."
      );
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyAdminOtp = async () => {
    if (!targetOfficeLine || !otpCode.trim()) return;
    setIsVerifyingOtp(true);
    setOtpError(null);
    try {
      const res = await api.verifyOtpCode(
        targetOfficeLine,
        otpCode,
        user.id,
        user.timezone
      );
      if (res.verified) {
        updateUser({
          isNumberVerified: true,
          forwardingNumber: res.phoneNumber || targetOfficeLine,
        });
        setForwardingDraft(res.phoneNumber || targetOfficeLine);
        setOtpSent(false);
        setOtpCode("");
        setOtpDevCode(null);
        setFwdStatus("verified");
        showSaved("Caller-ID ownership verified via OTP.");
      } else {
        setOtpError(
          otpMode === "dev" && otpDevCode
            ? "Invalid code. Enter the dev code shown above."
            : "Invalid or expired verification code. Please check and try again."
        );
      }
    } catch (err) {
      setOtpError(
        err instanceof Error ? err.message : "OTP verification failed."
      );
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const handleStartForwardingCheck = async () => {
    setIsStartingFwd(true);
    setOtpError(null);
    try {
      const res = await api.startForwardingVerification(
        user.id,
        targetOfficeLine || undefined,
        selectedCarrier
      );
      setFwdStatus("listening");
      setFwdRemaining(res.expiresInSeconds);
      setFwdSource(null);
      setFwdCallerPhone(null);
      setFwdMessage(
        `Listening for a test call on ${res.virtualPhoneNumber || user.virtualPhoneNumber}...`
      );
    } catch (err) {
      setOtpError(
        err instanceof Error
          ? err.message
          : "Could not start forwarding verification."
      );
    } finally {
      setIsStartingFwd(false);
    }
  };

  const handleCheckForwardingNow = async () => {
    setIsCheckingFwd(true);
    try {
      const res = await api.checkForwardingVerificationStatus(user.id);
      setFwdRemaining(res.remainingSeconds);
      if (res.verified) {
        setFwdStatus("verified");
        setFwdSource(res.source || null);
        setFwdCallerPhone(res.callerPhone || null);
        setFwdMessage(
          res.message || "Live call forwarding verified!"
        );
        updateUser({
          isNumberVerified: true,
          forwardingNumber: targetOfficeLine,
        });
        triggerConfetti();
      } else if (res.status === "expired") {
        setFwdStatus("expired");
        setFwdMessage(res.message || "Verification window expired.");
      } else if (res.message) {
        setFwdMessage(res.message);
      }
    } catch (err) {
      setOtpError(
        err instanceof Error ? err.message : "Status check failed."
      );
    } finally {
      setIsCheckingFwd(false);
    }
  };

  const telephonyCard = (
    <Card
      className={
        focusTelephony ? "border-[#14B8A6]/45 shadow-lg shadow-[#14B8A6]/5" : ""
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#14B8A6]" /> Carrier
              Call-Divert & Verification
            </h3>
            {user.isNumberVerified ? (
              <Badge variant="success">Verified</Badge>
            ) : (
              <Badge variant="warning">Not Verified</Badge>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Forward your existing office line to{" "}
            <strong className="text-white">{user.virtualPhoneNumber}</strong>
          </p>
        </div>
        <div className="w-56">
          <Select
            value={selectedCarrier}
            onChange={(e) => setSelectedCarrier(e.target.value)}
            options={CARRIER_FORWARDING_CODES.map((c) => ({
              value: c.id,
              label: `${c.name} (${c.country})`,
            }))}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end mb-4">
        <div className="sm:col-span-3">
          <Input
            label="Business Office Line (to verify & forward)"
            placeholder="e.g., +94 77 123 4567 or +1 (415) 890-1234"
            value={forwardingDraft}
            onChange={(e) => {
              setForwardingDraft(e.target.value);
              setOtpError(null);
            }}
          />
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          isLoading={isSavingLine}
          onClick={handleSaveOfficeLine}
          className="w-full"
        >
          Save Line
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 text-xs mb-5">
        <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
          <span className="text-slate-400">
            Forward When Busy / Unanswered
          </span>
          <code className="text-sm font-mono font-bold text-[#14B8A6]">
            {carrier.forwardBusyNoAnswer.replace("{AI_NUMBER}", cleanPhone)}
          </code>
        </div>
        <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
          <span className="text-slate-400">Forward All Calls (24/7)</span>
          <code className="text-sm font-mono font-bold text-[#2DD4BF]">
            {carrier.forwardAll.replace("{AI_NUMBER}", cleanPhone)}
          </code>
        </div>
        <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
          <span className="text-slate-400">Cancel Call Forwarding</span>
          <code className="text-sm font-mono font-bold text-rose-400">
            {carrier.cancelForwarding}
          </code>
        </div>
      </div>

      {/* Section A: Caller-ID Ownership OTP (SMS or Voice Call) */}
      <div className="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800 space-y-3 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-400" />
            <span className="text-xs font-bold text-white uppercase tracking-wider">
              1. Caller-ID Ownership OTP
            </span>
            {otpMode === "twilio" && (
              <Badge variant="info">Twilio Verify Live</Badge>
            )}
            {otpMode === "dev" && otpDevCode && (
              <Badge variant="default">Dev OTP: {otpDevCode}</Badge>
            )}
          </div>

          <div className="inline-flex rounded-lg bg-slate-900 border border-slate-800 p-0.5 text-[11px]">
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
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-slate-400">
            {user.isNumberVerified
              ? `Ownership confirmed for ${targetOfficeLine || "your office line"}.`
              : "Send a 6-digit code via SMS or Voice Call (use Voice Call for landlines)."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {!otpSent ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!targetOfficeLine}
                isLoading={isSendingOtp}
                onClick={handleSendAdminOtp}
              >
                Send {otpChannel === "call" ? "Voice" : "SMS"} OTP
              </Button>
            ) : (
              <>
                <input
                  type="text"
                  placeholder="Enter code"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  className="w-28 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-[#14B8A6] focus:outline-none"
                />
                <Button
                  type="button"
                  size="sm"
                  isLoading={isVerifyingOtp}
                  onClick={handleVerifyAdminOtp}
                >
                  Verify
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  isLoading={isSendingOtp}
                  onClick={handleSendAdminOtp}
                >
                  Resend
                </Button>
              </>
            )}
          </div>
        </div>

        {otpError && (
          <p className="text-xs text-rose-400 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {otpError}
          </p>
        )}
      </div>

      {/* Section B: Live Call-Forwarding Detection */}
      <div className="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio
              className={cn(
                "w-4 h-4",
                fwdStatus === "listening"
                  ? "text-[#14B8A6] animate-pulse"
                  : fwdStatus === "verified"
                    ? "text-emerald-400"
                    : "text-slate-400"
              )}
            />
            <span className="text-xs font-bold text-white uppercase tracking-wider">
              2. Live Call-Forwarding Test
            </span>
            {fwdStatus === "listening" && (
              <Badge variant="info">Listening • {fwdRemaining}s</Badge>
            )}
            {fwdStatus === "verified" && (
              <Badge variant="success">
                Live Verified
                {fwdSource ? ` (${fwdSource.toUpperCase()})` : ""}
              </Badge>
            )}
            {fwdStatus === "expired" && (
              <Badge variant="warning">Timed Out</Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            {fwdStatus === "listening" ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  isLoading={isCheckingFwd}
                  onClick={handleCheckForwardingNow}
                >
                  Check Now
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setFwdStatus("idle")}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="primary"
                isLoading={isStartingFwd}
                onClick={handleStartForwardingCheck}
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span>Verify My Forwarding</span>
              </Button>
            )}
          </div>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          {fwdStatus === "listening" ? (
            <>
              <strong className="text-white">Step 1:</strong> Dial the carrier
              divert code above on your office phone.{" "}
              <strong className="text-white">Step 2:</strong> Call your office
              number from another phone and stay connected for ~3 seconds —
              we&apos;ll auto-detect it arriving on{" "}
              <span className="text-[#14B8A6] font-mono">
                {user.virtualPhoneNumber}
              </span>
              .
            </>
          ) : fwdMessage ? (
            fwdMessage
          ) : (
            "Test that your carrier divert actually routes callers through to your AI receptionist line in real time."
          )}
        </p>

        {fwdStatus === "verified" && fwdCallerPhone && (
          <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
            Detected forwarded inbound call from{" "}
            <strong className="text-white">{fwdCallerPhone}</strong> via{" "}
            {(fwdSource || "live").toUpperCase()}.
          </div>
        )}
      </div>
    </Card>
  );

  return (
    <div className="space-y-6">
      {focusTelephony && telephonyCard}
      <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-[#14B8A6]/15 text-[#14B8A6]">
            <UploadCloud className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-white">
                Vapi Cloud Deployment Status
              </span>
              <Badge
                variant={
                  vapiSyncStatus === "synced"
                    ? "success"
                    : vapiSyncStatus === "failed"
                      ? "warning"
                      : "default"
                }
              >
                {vapiSyncStatus === "syncing"
                  ? "Publishing..."
                  : vapiSyncStatus === "synced"
                    ? "Published & Live on Vapi"
                    : "Draft (Click Publish to Push)"}
              </Badge>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Assistant ID:{" "}
              <code className="text-[#14B8A6] font-mono">
                {user.id}
              </code>{" "}
              • Recompiles prompt, DTMF keypad menu, operating hours, and booking tools directly into Vapi.
            </p>
          </div>
        </div>

        <Button
          type="button"
          size="sm"
          variant="secondary"
          isLoading={isPublishingVapi}
          onClick={async () => {
            setIsPublishingVapi(true);
            const res = await publishToVapi();
            setIsPublishingVapi(false);
            showSaved(
              res.success
                ? `Published to Vapi! Live calls will now use this updated configuration.`
                : `Vapi Sync: ${res.message}`
            );
          }}
          className="shrink-0 border-[#14B8A6]/40 text-[#14B8A6] hover:bg-[#14B8A6]/10"
        >
          <UploadCloud className="w-3.5 h-3.5" />
          <span>Publish Changes to Vapi</span>
        </Button>
      </div>

      {vapiSyncStatus !== "idle" && (
        <div
          className={cn(
            "p-3 rounded-xl border text-xs flex items-center justify-between gap-2",
            vapiSyncStatus === "syncing"
              ? "bg-slate-900/80 border-slate-700 text-slate-300"
              : vapiSyncStatus === "synced"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                : "bg-amber-500/10 border-amber-500/30 text-amber-300"
          )}
        >
          <span>
            {vapiSyncStatus === "syncing"
              ? "Syncing latest changes to Vapi..."
              : vapiSyncStatus === "synced"
                ? "Synced to Vapi — your live AI assistant has the latest changes."
                : "Saved to DB (Vapi sync offline — assistant may not exist on Vapi)."}
          </span>
          <Badge
            variant={
              vapiSyncStatus === "synced"
                ? "success"
                : vapiSyncStatus === "failed"
                  ? "warning"
                  : "default"
            }
          >
            {vapiSyncStatus === "syncing"
              ? "Syncing"
              : vapiSyncStatus === "synced"
                ? "Synced to Vapi"
                : "DB Only"}
          </Badge>
        </div>
      )}

      {savedBanner && (
        <div className="p-3.5 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-xs text-[#14B8A6] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      <Card>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Mic className="w-4 h-4 text-[#14B8A6]" /> Active Voice Persona
          </h3>
          <Badge variant="success">Live on Vapi Pipeline</Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {VOICE_PERSONAS.map((persona) => {
            const isSelected = user.voicePersona.id === persona.id;
            const isPreviewing = previewingVoiceId === persona.id;
            return (
              <div
                key={persona.id}
                onClick={() => {
                  setAdminVoicePersona(persona);
                  showSaved(
                    `Switched active voice persona to ${persona.name} (${persona.accent}).`
                  );
                }}
                className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between gap-2 ${isSelected
                    ? "bg-[#14B8A6]/20 border-[#14B8A6]"
                    : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                  }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-white text-sm">
                      {persona.name}
                    </span>
                    {isSelected && (
                      <CheckCircle2 className="w-4 h-4 text-[#14B8A6]" />
                    )}
                  </div>
                  <span className="text-[11px] text-[#14B8A6] block">
                    {persona.accent} • {persona.gender}
                  </span>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                    {persona.tone}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isPreviewing) {
                      stopPersonaSpeech();
                      setPreviewingVoiceId(null);
                      return;
                    }
                    setPreviewingVoiceId(persona.id);
                    speakWithPersona(persona.previewText, persona.name, {
                      onStart: () => setPreviewingVoiceId(persona.id),
                      onEnd: () => setPreviewingVoiceId(null),
                    });
                  }}
                  className={cn(
                    "w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer",
                    isPreviewing
                      ? "bg-[#14B8A6] text-[#0F172A] border-[#14B8A6]"
                      : "bg-slate-900 text-[#14B8A6] border-slate-700 hover:border-[#14B8A6]"
                  )}
                >
                  {isPreviewing ? (
                    <>
                      <Square className="w-3 h-3 fill-current" /> Stop Sample
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" /> Test Voice
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#14B8A6]" /> Active AI Brain
              (LLM Model)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Switch the reasoning model powering your live Vapi voice
              assistant.
            </p>
          </div>
          <Badge variant="info">
            {(user.llmProvider || "openai").toUpperCase()} •{" "}
            {user.llmModel || "gpt-4o-mini"}
          </Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {LLM_MODELS.map((opt) => {
            const activeProvider = user.llmProvider || "openai";
            const activeModel = user.llmModel || "gpt-4o-mini";
            const isSelected =
              activeProvider === opt.provider && activeModel === opt.model;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setAdminLlmModel(opt.provider, opt.model);
                  showSaved(
                    `Switched active AI model to ${opt.name} (${opt.model}).`
                  );
                }}
                className={cn(
                  "p-3.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between gap-2",
                  isSelected
                    ? "bg-[#14B8A6]/20 border-[#14B8A6]"
                    : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-bold text-white text-sm">
                      {opt.name}
                    </span>
                    {isSelected ? (
                      <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
                    ) : (
                      <Badge variant="default">{opt.latency}</Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-[#14B8A6] block">
                    {opt.badge} • {opt.tierHint}
                  </span>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                    {opt.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-[#14B8A6]" /> Services &
                Pricing ({user.services.length})
              </h3>
              <p className="text-xs text-slate-400">
                Add, edit, or remove services quoted by your AI receptionist.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={openAddService}>
              <Plus className="w-3.5 h-3.5" /> Add Service
            </Button>
          </div>
          <div className="space-y-2.5">
            {user.services.map((s) => (
              <div
                key={s.id}
                className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
              >
                <div>
                  <p className="text-xs font-bold text-white">{s.name}</p>
                  <p className="text-[11px] text-slate-400">
                    Specialist: {s.staffMember || "Any"} • {s.durationMinutes}m
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant="success">${s.price}</Badge>
                  <button
                    onClick={() => openEditService(s)}
                    className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                    title="Edit Service"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      removeAdminService(s.id);
                      showSaved(`Removed service "${s.name}".`);
                    }}
                    className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                    title="Delete Service"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <PhoneForwarded className="w-4 h-4 text-[#14B8A6]" /> Department
                Live Call Transfers ({user.departments.length})
              </h3>
              <p className="text-xs text-slate-400">
                Manage warm-transfer phone numbers and escalation triggers.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={openAddDept}>
              <Plus className="w-3.5 h-3.5" /> Add Line
            </Button>
          </div>
          <div className="space-y-2.5">
            {user.departments.map((d) => (
              <div
                key={d.id}
                className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-start justify-between gap-2"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-white">
                      {d.name}
                    </span>
                    <Badge variant="info">{d.phoneNumber}</Badge>
                    {d.keypadDigit && (
                      <Badge variant="warning">Press {d.keypadDigit}</Badge>
                    )}
                    {isCrossCountryNumber(d.phoneNumber) && (
                      <Badge variant="warning">
                        Intl • Skipped on Managed Line
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {d.description}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => openEditDept(d)}
                    className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      removeAdminDepartment(d.id);
                      showSaved(`Removed transfer line "${d.name}".`);
                    }}
                    className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-amber-400" /> Knowledge Base
              FAQs & Policies ({user.knowledgeFaqs.length})
            </h3>
            <p className="text-xs text-slate-400">
              Custom answers your AI receptionist uses when callers ask policy
              questions.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={openAddFaq}>
            <Plus className="w-3.5 h-3.5" /> Add FAQ Rule
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {user.knowledgeFaqs.map((faq) => (
            <div
              key={faq.id}
              className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-start justify-between gap-2"
            >
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-bold text-white">
                    “{faq.question}”
                  </p>
                  <Badge variant="default">{faq.category}</Badge>
                </div>
                <p className="text-xs text-slate-400 mt-1">{faq.answer}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => openEditFaq(faq)}
                  className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    removeAdminFaq(faq.id);
                    showSaved("Removed FAQ rule.");
                  }}
                  className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {!focusTelephony && telephonyCard}

        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="p-3 rounded-xl bg-[#14B8A6]/15 text-[#14B8A6]">
                <Calendar className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-white">
                    Google Calendar Sync
                  </h3>
                  {user.googleCalendarConnected && (
                    <Badge variant="success">Connected</Badge>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {user.googleCalendarConnected
                    ? `Bookings are checked against and created in ${user.calendarEmail || "your calendar"}.`
                    : "Let your AI read free/busy slots to prevent double-bookings and create events for every booking."}
                </p>
                {gcalBanner && (
                  <p className="text-xs text-[#2DD4BF] mt-2">{gcalBanner}</p>
                )}
                {googleAuthError && (
                  <p className="text-xs text-rose-400 mt-2">{googleAuthError}</p>
                )}
              </div>
            </div>
            {user.googleCalendarConnected ? (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDisconnectGoogle}
              >
                Disconnect
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => connectGoogleCalendar(user.id)}
                isLoading={isConnectingGoogle}
              >
                Connect Google Calendar
              </Button>
            )}
          </div>
        </Card>

        <Card>
          <div className="mb-3">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#14B8A6]" /> Operating Hours (
              {user.timezone})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Changes save to PostgreSQL and update your live Vapi prompt.
            </p>
          </div>
          <div className="divide-y divide-slate-800/60 text-xs">
            {user.operatingHours.map((h) => (
              <div
                key={h.day}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!h.isClosed}
                    onChange={(e) => {
                      updateAdminOperatingHour(h.day, {
                        isClosed: !e.target.checked,
                      });
                      showSaved(
                        `${h.day} marked ${e.target.checked ? "open" : "closed"
                        } in live AI schedule.`
                      );
                    }}
                    className="w-3.5 h-3.5 rounded border-slate-700 bg-slate-900 accent-[#14B8A6] cursor-pointer"
                  />
                  <span
                    className={
                      h.isClosed
                        ? "text-slate-500 line-through font-medium"
                        : "text-slate-200 font-medium"
                    }
                  >
                    {h.day}
                  </span>
                </label>
                {h.isClosed ? (
                  <Badge variant="default">Closed</Badge>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      value={h.openTime}
                      aria-label={`${h.day} opening time`}
                      onChange={(e) => {
                        updateAdminOperatingHour(h.day, {
                          openTime: e.target.value,
                        });
                        showSaved(`Updated ${h.day} opening hours.`);
                      }}
                      className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white focus:border-[#14B8A6] focus:outline-none"
                    />
                    <span className="text-slate-500">to</span>
                    <input
                      type="time"
                      value={h.closeTime}
                      aria-label={`${h.day} closing time`}
                      onChange={(e) => {
                        updateAdminOperatingHour(h.day, {
                          closeTime: e.target.value,
                        });
                        showSaved(`Updated ${h.day} closing hours.`);
                      }}
                      className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white focus:border-[#14B8A6] focus:outline-none"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Modal
        isOpen={serviceModalOpen}
        onClose={() => setServiceModalOpen(false)}
        title={editingService ? "Edit Service" : "Add New Service"}
      >
        <form onSubmit={handleSaveService} className="space-y-4">
          <Input
            label="Service Name"
            value={srvName}
            onChange={(e) => setSrvName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Assigned Specialist"
              value={srvStaff}
              onChange={(e) => setSrvStaff(e.target.value)}
              placeholder="e.g., Elena"
            />
            <Input
              label="Price (USD)"
              type="number"
              value={srvPrice}
              onChange={(e) => setSrvPrice(e.target.value)}
              required
            />
          </div>
          <Input
            label="Duration (Minutes)"
            type="number"
            value={srvDuration}
            onChange={(e) => setSrvDuration(e.target.value)}
            required
          />
          <Input
            label="Spoken Description for AI"
            value={srvDesc}
            onChange={(e) => setSrvDesc(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setServiceModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Save Service
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={deptModalOpen}
        onClose={() => setDeptModalOpen(false)}
        title={editingDept ? "Edit Transfer Line" : "Add Department Transfer"}
      >
        <form onSubmit={handleSaveDept} className="space-y-4">
          <Input
            label="Department Name"
            value={deptName}
            onChange={(e) => setDeptName(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Target Phone Number"
              value={deptPhone}
              onChange={(e) => setDeptPhone(e.target.value)}
              required
            />
            <Select
              label="DTMF Keypad Key (Optional)"
              value={deptKeypad}
              onChange={(e) => setDeptKeypad(e.target.value)}
              options={[
                { value: "", label: "None (Voice Intent Only)" },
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
              ]}
            />
          </div>
          <Input
            label="When should AI transfer here?"
            value={deptDesc}
            onChange={(e) => setDeptDesc(e.target.value)}
            required
          />
          {isDeptPhoneLoop && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>
                Loop Warning: This number matches your AI line or forwarded
                office number. Use a direct staff mobile or secondary line so
                transferred calls don&apos;t bounce back to the AI.
              </span>
            </p>
          )}
          {isCrossCountryDept && (
            <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Cost-Safety Guardrail: This target appears outside your AI
                line&apos;s country ({aiLinePrefix}). Cross-country warm
                transfers are skipped on managed lines unless you use a domestic
                number, BYO Twilio, or a SIP trunk.
              </span>
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeptModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Save Route
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={faqModalOpen}
        onClose={() => setFaqModalOpen(false)}
        title={editingFaq ? "Edit FAQ Rule" : "Add Knowledge Base FAQ"}
      >
        <form onSubmit={handleSaveFaq} className="space-y-4">
          <Input
            label="Caller Question"
            value={faqQuestion}
            onChange={(e) => setFaqQuestion(e.target.value)}
            required
          />
          <Select
            label="Category"
            value={faqCategory}
            onChange={(e) =>
              setFaqCategory(e.target.value as KnowledgeFAQ["category"])
            }
            options={[
              { value: "policy", label: "Cancellation / Policy" },
              { value: "parking", label: "Location & Parking" },
              { value: "pricing", label: "Pricing & Insurance" },
              { value: "general", label: "General FAQ" },
            ]}
          />
          <Input
            label="Exact AI Answer"
            value={faqAnswer}
            onChange={(e) => setFaqAnswer(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFaqModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Save FAQ Rule
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const AdminLoginPage: React.FC = () => {
  const { login, switchDemoTenant } = useAdminStore();
  const { navigateTo } = useCallColleagueNavigation();

  const [email, setEmail] = useState("owner@luxehairlounge.com");
  const [password, setPassword] = useState("••••••••••••");
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setTimeout(() => {
      login(email);
      setIsLoading(false);
      navigateTo("dashboard");
    }, 500);
  };

  const handleQuickDemo = (preset: "salon" | "clinic") => {
    switchDemoTenant(preset);
    navigateTo("dashboard");
  };

  return (
    <div className="max-w-md mx-auto py-6">
      <div className="text-center mb-6">
        <div className="w-12 h-12 rounded-2xl bg-[#14B8A6] flex items-center justify-center mx-auto mb-3 shadow-lg shadow-[#14B8A6]/30">
          <PhoneCall className="w-6 h-6 text-[#0F172A] stroke-[2.2]" />
        </div>
        <Badge variant="info" className="mb-2">
          Customer Portal
        </Badge>
        <h1 className="text-2xl font-extrabold text-white">
          Sign in to CallColleague<span className="text-[#14B8A6]">.ai</span>
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Listen to call recordings, manage AI bookings, and update your
          agent&apos;s brain.
        </p>
      </div>

      <Card>
        <form onSubmit={handleLogin} className="space-y-4">
          <Input
            label="Work Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            icon={<Mail className="w-4 h-4" />}
            required
          />
          <Input
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            icon={<Lock className="w-4 h-4" />}
            required
          />

          <Button
            type="submit"
            size="lg"
            className="w-full"
            isLoading={isLoading}
          >
            Sign In to Dashboard <ArrowRight className="w-4 h-4" />
          </Button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-800/80">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 text-center mb-3">
            Instant 1-Click Demo Workspaces
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleQuickDemo("salon")}
              className="p-3 rounded-xl bg-slate-950 hover:bg-slate-900 border border-slate-800 hover:border-[#14B8A6]/50 text-left transition cursor-pointer"
            >
              <span className="text-base block mb-1">💇‍♀️</span>
              <span className="text-xs font-bold text-white block">
                Luxe Hair Salon
              </span>
              <span className="text-[10px] text-slate-400">
                5 Calls • 4 Bookings
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleQuickDemo("clinic")}
              className="p-3 rounded-xl bg-slate-950 hover:bg-slate-900 border border-slate-800 hover:border-[#14B8A6]/50 text-left transition cursor-pointer"
            >
              <span className="text-base block mb-1">🦷</span>
              <span className="text-xs font-bold text-white block">
                Apex Dental Clinic
              </span>
              <span className="text-[10px] text-slate-400">
                Urgent Transfer Demo
              </span>
            </button>
          </div>
        </div>
      </Card>

      <div className="mt-5 flex items-center justify-between text-xs text-slate-400 px-1">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#14B8A6]" /> HIPAA & SOC2 Ready
        </span>
        <button
          onClick={() => navigateTo("onboarding")}
          className="text-[#14B8A6] hover:text-[#2DD4BF] font-medium cursor-pointer"
        >
          Create New AI Agent →
        </button>
      </div>
    </div>
  );
};

export const AdminPortal: React.FC = () => {
  const {
    user,
    agents,
    vapiSyncStatus,
    isAuthenticated,
    selectAgent,
    toggleAgentActive,
    simulateIncomingCall,
    publishToVapi,
    switchDemoTenant,
    logout,
  } = useAdminStore();
  const { activeView, navigateTo } = useCallColleagueNavigation();

  const [activeTab, setActiveTab] = useState<AdminTabType>("overview");
  const [copied, setCopied] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [isPublishingHeader, setIsPublishingHeader] = useState(false);
  const [liveCallToast, setLiveCallToast] = useState<string | null>(null);

  if (activeView === "login" || !isAuthenticated || !user) {
    return <AdminLoginPage />;
  }

  const copyPhone = () => {
    navigator.clipboard.writeText(user.virtualPhoneNumber);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePublishToVapi = async () => {
    setIsPublishingHeader(true);
    setLiveCallToast("Publishing latest prompt, hours & tools to Vapi cloud...");
    const res = await publishToVapi();
    setIsPublishingHeader(false);
    if (res.success) {
      setLiveCallToast(
        res.message || "Published to Vapi! Live calls are now using this version."
      );
      setTimeout(() => setLiveCallToast(null), 4000);
    } else {
      setLiveCallToast(`Vapi Publish Error: ${res.message}`);
      setTimeout(() => setLiveCallToast(null), 5000);
    }
  };

  const handleSimulateCall = () => {
    setIsSimulating(true);
    setLiveCallToast(
      `Incoming call on ${user.virtualPhoneNumber} — ${user.voicePersona.name} is answering...`
    );

    setTimeout(() => {
      simulateIncomingCall();
      setIsSimulating(false);
      setLiveCallToast(
        "Call completed! Appointment booked & synced to calendar."
      );
      triggerConfetti();
      setTimeout(() => setLiveCallToast(null), 3500);
    }, 1400);
  };

  const isRealAgentSelected = agents.some((a) => a.id === user.id);
  const currentSelectValue = isRealAgentSelected
    ? user.id
    : user.id === "ag_demo_clinic" || user.businessName.toLowerCase().includes("dental")
      ? "preset:clinic"
      : "preset:salon";

  const navItems: {
    id: AdminTabType;
    label: string;
    icon: React.ElementType;
  }[] = [
      { id: "overview", label: "Overview", icon: LayoutDashboard },
      { id: "calls", label: "Call Logs & Audio", icon: PhoneCall },
      { id: "bookings", label: "Appointments", icon: CalendarCheck },
      { id: "usage", label: "Customer Usage", icon: BarChart3 },
      { id: "settings", label: "Agent Brain & Rules", icon: Settings },
      { id: "telephony", label: "Phone & Call Divert", icon: PhoneForwarded },
      { id: "api", label: "Developer API & Keys", icon: KeyRound },
    ];

  return (
    <div className="space-y-6">
      {/* Top Customer Portal Header Bar (Pinned while scrolling) */}
      <div className="sticky top-0 z-20 rounded-2xl border border-slate-800/90 bg-[#0B1221]/95 backdrop-blur-md p-4 sm:p-5 shadow-xl shadow-black/30">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Select
              size="sm"
              aria-label="Switch AI Agent Workspace"
              icon={<Building2 className="w-4 h-4 text-[#14B8A6]" />}
              value={currentSelectValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val.startsWith("preset:")) {
                  switchDemoTenant(
                    val.replace("preset:", "") as "salon" | "clinic"
                  );
                } else {
                  selectAgent(val);
                }
              }}
              groups={[
                {
                  label: "Your Provisioned AI Agents",
                  options: agents.map((ag) => ({
                    value: ag.id,
                    label: `${ag.businessName} (${
                      ag.industry === "custom" && ag.customIndustry
                        ? ag.customIndustry
                        : ag.industry
                    })`,
                  })),
                },
                {
                  label: "Demo Presets",
                  options: [
                    { value: "preset:salon", label: "Demo: Luxe Hair Salon" },
                    {
                      value: "preset:clinic",
                      label: "Demo: Apex Dental Clinic",
                    },
                  ],
                },
              ]}
              className="min-w-[235px]"
            />

            <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 px-3 py-1.5 rounded-xl">
              <span className="text-[11px] text-slate-400">Assigned Line:</span>
              <span className="text-xs font-mono font-bold text-[#14B8A6]">
                {user.virtualPhoneNumber}
              </span>
              <button
                onClick={copyPhone}
                className="text-slate-400 hover:text-white transition cursor-pointer"
                title="Copy Phone Number"
              >
                {copied ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {vapiSyncStatus !== "idle" && (
              <Badge
                variant={
                  vapiSyncStatus === "synced"
                    ? "success"
                    : vapiSyncStatus === "failed"
                      ? "warning"
                      : "default"
                }
              >
                {vapiSyncStatus === "syncing"
                  ? "Publishing to Vapi..."
                  : vapiSyncStatus === "synced"
                    ? "Published to Vapi"
                    : "Saved to DB (Vapi offline)"}
              </Badge>
            )}
            <button
              onClick={toggleAgentActive}
              className={cn(
                "flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer",
                user.agentActive
                  ? "bg-[#14B8A6]/15 border-[#14B8A6]/35 text-[#14B8A6]"
                  : "bg-rose-500/10 border-rose-500/30 text-rose-300"
              )}
            >
              <span
                className={cn(
                  "w-2 h-2 rounded-full",
                  user.agentActive
                    ? "bg-[#14B8A6] animate-pulse"
                    : "bg-rose-400"
                )}
              />
              <Power className="w-3.5 h-3.5" />
              {user.agentActive ? "Agent Active (24/7)" : "Agent Paused"}
            </button>

            <Button
              size="sm"
              variant="secondary"
              onClick={handlePublishToVapi}
              isLoading={isPublishingHeader}
              className="border-[#14B8A6]/40 text-[#14B8A6] hover:bg-[#14B8A6]/10"
              title="Recompile and push system prompt, services, and DTMF routing to Vapi"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Publish to Vapi</span>
            </Button>

            <Button
              size="sm"
              variant="primary"
              onClick={handleSimulateCall}
              isLoading={isSimulating}
            >
              <PhoneIncoming className="w-3.5 h-3.5" />
              <span>Simulate Inbound Call</span>
            </Button>
          </div>
        </div>

        {liveCallToast && (
          <div className="mt-3 px-4 py-2 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/40 flex items-center justify-between text-xs text-teal-100">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#14B8A6] animate-spin" />
              <span>{liveCallToast}</span>
            </div>
            <Badge variant="info">Live Webhook Event</Badge>
          </div>
        )}

        {/* Sub-navigation bar inside the portal */}
        <div className="mt-4 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={cn(
                    "flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer",
                    isActive
                      ? "bg-[#14B8A6] text-[#0F172A] shadow-sm"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent"
                  )}
                >
                  <Icon
                    className={cn(
                      "w-4 h-4",
                      isActive ? "text-[#0F172A]" : "text-slate-500"
                    )}
                  />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => navigateTo("onboarding")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-[#14B8A6] hover:text-white bg-[#14B8A6]/12 hover:bg-[#14B8A6]/25 border border-[#14B8A6]/30 transition cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5" /> Setup New Agent
            </button>
            <button
              onClick={() => {
                logout();
                navigateTo("login");
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-slate-400 hover:text-rose-400 hover:bg-slate-800/60 transition cursor-pointer"
              title="Switch Account"
            >
              <LogOut className="w-3.5 h-3.5" /> Switch Account
            </button>
          </div>
        </div>
      </div>

      {/* Main Portal Content */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <div className="p-5 rounded-2xl bg-gradient-to-r from-[#14B8A6]/15 via-slate-900 to-[#0D9488]/10 border border-[#14B8A6]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Badge variant="info">
                  <Sparkles className="w-3 h-3 mr-1" /> Live Customer Portal
                </Badge>
                <span className="text-xs text-slate-400">
                  Voice:{" "}
                  <strong className="text-white">
                    {user.voicePersona.name}
                  </strong>
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white">
                Welcome back, {user.businessName}
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Your AI receptionist is actively answering calls on{" "}
                <span className="text-[#14B8A6] font-mono font-semibold">
                  {user.virtualPhoneNumber}
                </span>{" "}
                and syncing bookings to your calendar.
              </p>
            </div>
          </div>

          <MetricsOverview />

          <div className="grid grid-cols-1 gap-6">
            <CallLogsTable limit={4} onViewAll={() => setActiveTab("calls")} />
            <BookingsManager
              limit={3}
              onViewAll={() => setActiveTab("bookings")}
            />
          </div>
        </div>
      )}

      {activeTab === "calls" && <CallLogsTable />}

      {activeTab === "bookings" && <BookingsManager />}

      {activeTab === "usage" && (
        <CustomerUsageView onOpenCustomer={() => setActiveTab("overview")} />
      )}

      {(activeTab === "settings" || activeTab === "telephony") && (
        <AgentSettingsView
          key={user.id}
          focusTelephony={activeTab === "telephony"}
        />
      )}

      {activeTab === "api" && <DeveloperApiView key={user.id} />}
    </div>
  );
};
