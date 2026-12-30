"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { Copy, CheckCircle2, Sparkles, PhoneCall, PhoneForwarded, Clock, Play, Calendar, Mic, Briefcase, BookOpen, Smartphone, Plus, Trash2, Edit3, Lock, Square, AlertCircle, KeyRound, Radio } from "lucide-react";
import { api, speakWithPersona, stopPersonaSpeech, useGoogleAuth } from "./hooks";
import { useAdminStore } from "./CallColleagueContext";
import { ServiceItem, DepartmentRoute, KnowledgeFAQ } from "./types";
import { LLM_MODELS, VOICE_PERSONAS, CARRIER_FORWARDING_CODES, isLlmAllowedForPlan } from "./industryTemplates";
import { Card, Button, Badge, Input, Select, Modal, cn, triggerConfetti } from "./ui";
import { TimezoneSelect } from "./TimezoneSelect";

export const AgentSettingsView: React.FC<{ focusTelephony?: boolean }> = ({
  focusTelephony = false,
}) => {
  const { user: authUser } = useAuth();
  const isPlatformAdmin = authUser?.role === "admin";
  const {
    user,
    vapiSyncStatus,
    updateUser,
    setAdminVoicePersona,
    setAdminLlmModel,
    setAdminTimezone,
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
  const [brainSubTab, setBrainSubTab] = useState<
    "persona" | "services" | "routing" | "schedule"
  >(() => {
    if (typeof window === "undefined") return "persona";
    const saved = window.sessionStorage.getItem("cc_brain_subtab_v1");
    return saved === "persona" ||
      saved === "services" ||
      saved === "routing" ||
      saved === "schedule"
      ? saved
      : "persona";
  });

  const selectBrainSubTab = (
    tab: "persona" | "services" | "routing" | "schedule"
  ) => {
    setBrainSubTab(tab);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem("cc_brain_subtab_v1", tab);
    }
  };
  const [copiedAssistantId, setCopiedAssistantId] = useState(false);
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
      window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash
    );
  }, []);

  const handleDisconnectGoogle = async () => {
    if (user && window.confirm("Disconnect Google Calendar? Linked bookings will stop syncing.") && (await disconnectGoogleCalendar(user.id))) {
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

  const brainTabs = [
    { id: "persona" as const, label: "Voice & AI Model", icon: Mic },
    {
      id: "services" as const,
      label: `Services (${user.services.length})`,
      icon: Briefcase,
    },
    {
      id: "routing" as const,
      label: `Transfers & FAQs (${user.departments.length + user.knowledgeFaqs.length})`,
      icon: BookOpen,
    },
    { id: "schedule" as const, label: "Hours & Calendar", icon: Clock },
  ];

  const isLiveDeployedAgent =
    !user.id.startsWith("ag_demo_") && user.id !== "usr_demo_01";

  const copyAssistantId = () => {
    navigator.clipboard.writeText(user.id);
    setCopiedAssistantId(true);
    setTimeout(() => setCopiedAssistantId(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="px-4 py-3 rounded-xl bg-slate-900/75 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <Badge
            variant={
              vapiSyncStatus === "failed"
                ? "warning"
                : !isLiveDeployedAgent || vapiSyncStatus === "syncing"
                  ? "info"
                  : "success"
            }
          >
            {vapiSyncStatus === "syncing"
              ? "Syncing..."
              : vapiSyncStatus === "failed"
                ? "Sync failed"
                : isLiveDeployedAgent
                  ? user.agentActive ? "Live" : "Inactive"
                  : "Demo Preview"}
          </Badge>
          <span className="text-slate-400">
            {vapiSyncStatus === "failed"
              ? "Select Retry in the header to sync your changes."
              : isLiveDeployedAgent
                ? "Changes auto-sync to your live assistant."
                : "Changes apply to your local preview."}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">Assistant ID:</span>
          <code className="px-2 py-0.5 rounded-md bg-slate-950 border border-slate-800 text-[#14B8A6] font-mono">
            {user.id}
          </code>
          <button
            type="button"
            onClick={copyAssistantId}
            className="p-1 text-slate-400 hover:text-white transition cursor-pointer"
            title="Copy Assistant ID"
          >
            {copiedAssistantId ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {savedBanner && (
        <div className="p-3.5 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-xs text-[#14B8A6] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      {focusTelephony ? (
        telephonyCard
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 p-2 rounded-2xl bg-slate-950/90 border border-slate-800">
            {brainTabs.map((tab) => {
              const Icon = tab.icon;
              const isSelected = brainSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectBrainSubTab(tab.id)}
                  className={cn(
                    "inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer",
                    isSelected
                      ? "bg-[#14B8A6] text-[#0F172A] shadow-sm"
                      : "text-slate-400 hover:text-white hover:bg-slate-900"
                  )}
                >
                  <Icon
                    className={cn(
                      "w-3.5 h-3.5",
                      isSelected ? "text-[#0F172A]" : "text-[#14B8A6]"
                    )}
                  />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {brainSubTab === "persona" && (
            <div className="space-y-6">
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
              {!isPlatformAdmin && user.planTier === "starter"
                ? "Starter includes all 4 high-speed models. Growth ($199+) unlocks GPT-4o & Claude 3.5 Sonnet."
                : "Switch the reasoning model powering your live Vapi voice assistant."}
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
            const isLocked =
              !isPlatformAdmin && !isLlmAllowedForPlan(opt, user.planTier);
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isLocked}
                onClick={() => {
                  if (isLocked) return;
                  setAdminLlmModel(opt.provider, opt.model);
                  showSaved(
                    `Switched active AI model to ${opt.name} (${opt.model}).`
                  );
                }}
                className={cn(
                  "p-3.5 rounded-xl border text-left transition flex flex-col justify-between gap-2",
                  isLocked
                    ? "bg-slate-950/40 border-slate-800/70 opacity-60 cursor-not-allowed"
                    : isSelected
                      ? "bg-[#14B8A6]/20 border-[#14B8A6] cursor-pointer"
                      : "bg-slate-950/60 border-slate-800 hover:border-slate-700 cursor-pointer"
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-bold text-white text-sm">
                      {opt.name}
                    </span>
                    {isLocked ? (
                      <Badge variant="warning">
                        <Lock className="w-3 h-3 mr-1" /> Growth+
                      </Badge>
                    ) : isSelected ? (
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
            </div>
          )}

          {brainSubTab === "services" && (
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
          )}

          {brainSubTab === "routing" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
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
        <div className="space-y-3">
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
            </div>
          )}

          {brainSubTab === "schedule" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
          <div className="flex flex-col items-start gap-4">
            <div className="flex items-start gap-3.5">
              <div className="p-3 rounded-xl bg-[#14B8A6]/15 text-[#14B8A6]">
                <Calendar className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-white">
                    Google Calendar Sync
                  </h3>
                  {user.googleCalendarConfigured === false ? (
                    <Badge variant="warning">Unavailable</Badge>
                  ) : user.googleCalendarConnected && (
                    <Badge variant="success">Connected</Badge>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {user.googleCalendarConfigured === false
                    ? "Contact your administrator to enable Google Calendar sync."
                    : user.googleCalendarConnected
                    ? `Bookings are checked against and created in ${user.calendarEmail || "your calendar"}.`
                    : "Check availability before booking and add confirmed appointments to Google Calendar."}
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
            ) : user.googleCalendarConfigured !== false && (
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
          <div className="mb-4">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#14B8A6]" /> Operating Hours
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Changes save to PostgreSQL and update your live Vapi prompt.
            </p>
          </div>
          <div className="mb-5 pb-5 border-b border-slate-800/60 max-w-md">
            <TimezoneSelect
              id="agent-operating-timezone"
              value={user.timezone}
              onChange={(tz) => {
                setAdminTimezone(tz);
                showSaved(`Operating timezone updated to ${tz}.`);
              }}
            />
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
          )}
        </>
      )}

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
