"use client";

import { browserTimezone } from "./timezones";
import React, { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { ccAuthFetch } from "./hooks";
import {
  AdminUser,
  AppointmentItem,
  CallColleagueView,
  CallLogItem,
  DepartmentRoute,
  IndustryType,
  KnowledgeFAQ,
  LlmProvider,
  OperatingHour,
  PhoneCountry,
  PlanTier,
  ServiceItem,
  SipTrunkConfig,
  TelephonySetupType,
  VoicePersona,
} from "./types";
import {
  CARRIER_FORWARDING_CODES,
  DEFAULT_OPERATING_HOURS,
  INDUSTRY_TEMPLATES,
  VOICE_PERSONAS,
} from "./industryTemplates";
import {
  DEMO_TENANT_PRESETS,
  MOCK_APPOINTMENTS,
  MOCK_CALL_LOGS,
} from "./mockAdminData";

export interface OnboardingStoreState {
  currentStep: number;
  maxUnlockedStep: number;
  businessName: string;
  industry: IndustryType;
  customIndustry: string;
  timezone: string;
  operatingHours: OperatingHour[];
  services: ServiceItem[];
  departments: DepartmentRoute[];
  knowledgeFaqs: KnowledgeFAQ[];
  voicePersona: VoicePersona;
  llmProvider: LlmProvider;
  llmModel: string;
  googleCalendarConnected: boolean;
  calendarEmail: string;
  telephonySetupType: TelephonySetupType;
  forwardingNumber: string;
  selectedCarrierId: string;
  isNumberVerified: boolean;
  sipConfig: SipTrunkConfig;
  planTier: PlanTier;
  phoneCountry: PhoneCountry;
  selectedPhoneNumber: string;
  provisionedAgentId: string | null;
  virtualPhoneNumber: string | null;

  setStep: (step: number) => void;
  nextStep: () => void;
  prevStep: () => void;
  setBusinessInfo: (info: {
    businessName?: string;
    industry?: IndustryType;
    customIndustry?: string;
    timezone?: string;
  }) => void;
  applyIndustryTemplate: (industry: IndustryType) => void;
  updateOperatingHour: (day: string, updates: Partial<OperatingHour>) => void;
  addService: (service: ServiceItem) => void;
  removeService: (id: string) => void;
  addDepartment: (dept: DepartmentRoute) => void;
  updateDepartment: (id: string, updates: Partial<DepartmentRoute>) => void;
  removeDepartment: (id: string) => void;
  addFaq: (faq: KnowledgeFAQ) => void;
  removeFaq: (id: string) => void;
  setVoicePersona: (persona: VoicePersona) => void;
  setLlmModel: (provider: LlmProvider, model: string) => void;
  setGoogleCalendarConnected: (connected: boolean) => void;
  setCalendarEmail: (email: string) => void;
  setTelephonySetupType: (type: TelephonySetupType) => void;
  setForwardingNumber: (num: string) => void;
  setSelectedCarrierId: (id: string) => void;
  setNumberVerified: (verified: boolean) => void;
  setSipConfig: (config: Partial<SipTrunkConfig>) => void;
  setPlanTier: (tier: PlanTier) => void;
  setPhoneCountry: (country: PhoneCountry) => void;
  setSelectedPhoneNumber: (num: string) => void;
  setProvisionedResult: (agentId: string, phoneNumber: string) => void;
  hydrateDraft: (config: Record<string, unknown>, jumpToStep?: number) => void;
  resetWizard: () => void;
}

export type VapiSyncStatus = "idle" | "syncing" | "synced" | "failed";

export interface AdminStoreState {
  user: AdminUser | null;
  agents: AdminUser[];
  agentsLoaded: boolean;
  vapiSyncStatus: VapiSyncStatus;
  isAuthenticated: boolean;
  callLogs: CallLogItem[];
  appointments: AppointmentItem[];

  login: (email: string, businessName?: string) => void;
  logout: () => void;
  selectAgent: (agentId: string) => void;
  toggleAgentActive: () => void;
  updateUser: (updates: Partial<AdminUser>) => void;
  setAdminVoicePersona: (persona: VoicePersona) => void;
  setAdminLlmModel: (provider: LlmProvider, model: string) => void;
  setAdminPlanTier: (tier: PlanTier) => void;

  addAdminService: (service: ServiceItem) => void;
  updateAdminService: (id: string, updates: Partial<ServiceItem>) => void;
  removeAdminService: (id: string) => void;

  addAdminDepartment: (dept: DepartmentRoute) => void;
  updateAdminDepartment: (
    id: string,
    updates: Partial<DepartmentRoute>
  ) => void;
  removeAdminDepartment: (id: string) => void;

  addAdminFaq: (faq: KnowledgeFAQ) => void;
  updateAdminFaq: (id: string, updates: Partial<KnowledgeFAQ>) => void;
  removeAdminFaq: (id: string) => void;
  updateAdminOperatingHour: (
    day: string,
    updates: Partial<OperatingHour>
  ) => void;

  updateAppointmentStatus: (
    id: string,
    status: AppointmentItem["status"]
  ) => Promise<boolean>;
  activityError: string | null;
  refreshActivity: () => Promise<void>;
  rescheduleAppointment: (id: string, newDateTime: string) => Promise<boolean>;
  simulateIncomingCall: () => void;
  retrySync: () => void;
  switchDemoTenant: (preset: "salon" | "clinic") => void;
}

export interface NavigationContextValue {
  activeView: CallColleagueView;
  navigateTo: (view: CallColleagueView) => void;
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";

const initialTemplate = INDUSTRY_TEMPLATES.salon;

const DEFAULT_ADMIN_USER: AdminUser = {
  id: "usr_demo_01",
  email: "owner@luxehairlounge.com",
  businessName: initialTemplate.defaultBusinessName,
  industry: "salon",
  virtualPhoneNumber: "+1 (888) 412-9940",
  agentActive: true,
  planTier: "growth",
  timezone: "America/New_York",
  voicePersona: VOICE_PERSONAS[0],
  llmProvider: "openai",
  llmModel: "gpt-4o-mini",
  services: initialTemplate.defaultServices,
  departments: initialTemplate.defaultDepartments,
  knowledgeFaqs: initialTemplate.defaultFaqs,
  operatingHours: DEFAULT_OPERATING_HOURS,
};

const OnboardingContext = createContext<OnboardingStoreState | null>(null);
const AdminContext = createContext<AdminStoreState | null>(null);
const NavigationContext = createContext<NavigationContextValue | null>(null);

export const CallColleagueProvider: React.FC<{
  children: React.ReactNode;
  initialView?: CallColleagueView;
}> = ({ children, initialView = "onboarding" }) => {
  const { token } = useAuth();
  const [activeView, setActiveView] = useState<CallColleagueView>(() => {
    if (typeof window === "undefined") return initialView;
    const saved = window.sessionStorage.getItem("cc_active_view_v1");
    return saved === "onboarding" || saved === "dashboard" || saved === "login"
      ? saved
      : initialView;
  });

  // Onboarding Store State
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [maxUnlockedStep, setMaxUnlockedStep] = useState<number>(1);
  const [businessName, setBusinessName] = useState<string>("");
  const [industry, setIndustry] = useState<IndustryType>("salon");
  const [customIndustry, setCustomIndustry] = useState<string>("");
  const [timezone, setTimezone] = useState<string>("");
  useEffect(() => {
    // Detect once after hydration. Restored drafts and manual choices take precedence.
    setTimezone(current => current || browserTimezone());
  }, []);
  const [operatingHours, setOperatingHours] = useState<OperatingHour[]>(
    DEFAULT_OPERATING_HOURS
  );
  const [services, setServices] = useState<ServiceItem[]>(
    initialTemplate.defaultServices
  );
  const [departments, setDepartments] = useState<DepartmentRoute[]>(
    initialTemplate.defaultDepartments
  );
  const [knowledgeFaqs, setKnowledgeFaqs] = useState<KnowledgeFAQ[]>(
    initialTemplate.defaultFaqs
  );
  const [voicePersona, setVoicePersona] = useState<VoicePersona>(
    VOICE_PERSONAS[0]
  );
  const [llmProvider, setLlmProvider] = useState<LlmProvider>("openai");
  const [llmModel, setLlmModelState] = useState<string>("gpt-4o-mini");
  const [googleCalendarConnected, setGoogleCalendarConnected] =
    useState<boolean>(false);
  const [calendarEmail, setCalendarEmail] = useState<string>("");
  const [telephonySetupType, setTelephonySetupType] =
    useState<TelephonySetupType>("new_dedicated_number");
  const [forwardingNumber, setForwardingNumber] = useState<string>("");
  const [selectedCarrierId, setSelectedCarrierId] = useState<string>(
    CARRIER_FORWARDING_CODES[0].id
  );
  const [isNumberVerified, setIsNumberVerified] = useState<boolean>(false);
  const [sipConfig, setSipConfigState] = useState<SipTrunkConfig>({
    sipUri: "",
    authUsername: "",
    transport: "TLS",
  });
  const [planTier, setPlanTier] = useState<PlanTier>("growth");
  const [phoneCountry, setPhoneCountry] = useState<PhoneCountry>("US");
  const [selectedPhoneNumber, setSelectedPhoneNumber] = useState<string>("");
  const [provisionedAgentId, setProvisionedAgentId] = useState<string | null>(
    null
  );
  const [virtualPhoneNumber, setVirtualPhoneNumber] = useState<string | null>(
    null
  );

  // Admin Store State
  const [user, setUser] = useState<AdminUser | null>(DEFAULT_ADMIN_USER);
  const [agents, setAgents] = useState<AdminUser[]>([DEFAULT_ADMIN_USER]);
  const [agentsLoaded, setAgentsLoaded] = useState<boolean>(false);
  const [syncStates, setSyncStates] = useState<Record<string, VapiSyncStatus>>({});
  const vapiSyncStatus = user ? syncStates[user.id] ?? "idle" : "idle";
  const pendingEdits = React.useRef(new Map<string, Partial<AdminUser>>());
  const syncing = React.useRef(new Set<string>());
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(true);
  const [callLogs, setCallLogs] = useState<CallLogItem[]>(token ? [] : MOCK_CALL_LOGS);
  const [appointments, setAppointments] =
    useState<AppointmentItem[]>(token ? [] : MOCK_APPOINTMENTS);

  const [activityError, setActivityError] = useState<string | null>(null);
  const activityRequest = React.useRef(0);
  const loadTenantActivity = async (tenantId: string, isCancelled?: () => boolean) => {
    const request = ++activityRequest.current;
    const stale = () => isCancelled?.() || activityRequest.current !== request;
    const errors = await Promise.all(
      (["calls", "appointments"] as const).map(async (resource) => {
        try {
          const response = await ccAuthFetch(API_BASE_URL + "/" + resource + "?tenantId=" + encodeURIComponent(tenantId));
          if (response.status === 401) return "Please sign in again to refresh " + resource + ".";
          if (!response.ok) return "Could not refresh " + resource + " (HTTP " + response.status + ").";
          const rows = (await response.json())[resource];
          if (!Array.isArray(rows)) return "Unexpected response for " + resource + ".";
          if (!stale()) {
            if (resource === "calls") setCallLogs(rows);
            else setAppointments(rows);
          }
          return null;
        } catch {
          return "Could not load " + resource + ". Check the connection and retry.";
        }
      })
    );
    if (!stale()) setActivityError(errors.filter(Boolean).join(" ") || null);
  };

  const saveAppointment = async (id: string, changes: Partial<AppointmentItem>) => {
    const request = activityRequest.current;
    let saved = changes;
    if (user && !user.id.startsWith("ag_demo_") && user.id !== "usr_demo_01") {
      try {
        const response = await ccAuthFetch(API_BASE_URL + "/appointments/" + encodeURIComponent(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(changes),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "Appointment update failed");
        saved = result.appointment;
      } catch (error) {
        if (request === activityRequest.current) setActivityError(error instanceof Error ? error.message : "Appointment update failed");
        return false;
      }
    }
    if (request !== activityRequest.current) return false;
    setActivityError(null);
    setAppointments(prev => prev.map(apt => apt.id === id ? { ...apt, ...saved } : apt));
    return true;
  };

  // Serialize saves per agent. New edits take precedence over failed edits.
  const syncAgent = async (id: string) => {
    if (syncing.current.has(id)) return;
    syncing.current.add(id);
    const status = (value: VapiSyncStatus) =>
      setSyncStates(prev => ({ ...prev, [id]: value }));
    status("syncing");
    const url = `${API_BASE_URL}/agents/${encodeURIComponent(id)}`;
    try {
      let synced = false;
      if (!pendingEdits.current.has(id)) {
        // The save succeeded but the live assistant needs another update.
        const response = await ccAuthFetch(url + "/publish", { method: "POST" });
        synced = response.ok && (await response.json()).published === true;
      }
      while (pendingEdits.current.has(id)) {
        const edits = pendingEdits.current.get(id)!;
        pendingEdits.current.delete(id);
        try {
          const response = await ccAuthFetch(url, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(edits),
          });
          if (!response.ok) throw new Error("Save failed");
          const data = await response.json();
          synced = data.vapiSynced === true;
          const tenant: AdminUser | undefined = data.tenant;
          if (tenant && !pendingEdits.current.has(id)) {
            setAgents(prev => prev.some(agent => agent.id === id)
              ? prev.map(agent => agent.id === id ? tenant : agent)
              : [tenant, ...prev]);
          }
        } catch (error) {
          pendingEdits.current.set(id, { ...edits, ...pendingEdits.current.get(id) });
          throw error;
        }
      }
      status(synced ? "synced" : "failed");
    } catch {
      status("failed");
    } finally {
      syncing.current.delete(id);
    }
  };

  const pushTenantUpdates = (id: string, updates: Partial<AdminUser>) => {
    setAgents(prev => prev.map(agent => agent.id === id ? { ...agent, ...updates } : agent));
    pendingEdits.current.set(id, { ...pendingEdits.current.get(id), ...updates });
    void syncAgent(id);
  };

  useEffect(() => {
    let active = true;
    const loadPersistedState = async () => {
      activityRequest.current++;
      setActivityError(null);
      if (!token) {
        if (!active) return;
        setAgents([DEFAULT_ADMIN_USER]);
        setUser(DEFAULT_ADMIN_USER);
        setCallLogs(MOCK_CALL_LOGS);
        setAppointments(MOCK_APPOINTMENTS);
        setAgentsLoaded(true);
        return;
      }
      setAgentsLoaded(false);
      setAgents([]);
      setCallLogs([]);
      setAppointments([]);
      try {
        const agentsRes = await ccAuthFetch(`${API_BASE_URL}/agents`);
        if (!active) return;
        if (!agentsRes.ok) throw new Error();
        {
          const agentsData = (await agentsRes.json()) as {
            agents?: AdminUser[];
          };
          if (Array.isArray(agentsData.agents) && agentsData.agents.length > 0) {
            setAgents(agentsData.agents);
            const urlAgentId =
              typeof window !== "undefined"
                ? new URLSearchParams(window.location.search).get("agentId") ||
                  window.sessionStorage.getItem("cc_selected_agent_id_v1")
                : null;
            const picked =
              (urlAgentId && agentsData.agents.find((a) => a.id === urlAgentId)) ||
              agentsData.agents[0];
            setUser(picked);
            await loadTenantActivity(picked.id, () => !active);
          } else {
            setAgents([]);
            setUser(DEFAULT_ADMIN_USER);
            setCallLogs([]);
            setAppointments([]);
          }
        }
      } catch {
        if (active) setActivityError("Could not load your agents. Please reload this page.");
      } finally {
        if (active) setAgentsLoaded(true);
      }
    };
    loadPersistedState();
    return () => {
      active = false;
    };
  }, [token]);

  const onboardingValue: OnboardingStoreState = {
    currentStep,
    maxUnlockedStep,
    businessName,
    industry,
    customIndustry,
    timezone,
    operatingHours,
    services,
    departments,
    knowledgeFaqs,
    voicePersona,
    llmProvider,
    llmModel,
    googleCalendarConnected,
    calendarEmail,
    telephonySetupType,
    forwardingNumber,
    selectedCarrierId,
    isNumberVerified,
    sipConfig,
    planTier,
    phoneCountry,
    selectedPhoneNumber,
    provisionedAgentId,
    virtualPhoneNumber,

    setStep: (step) => {
      const target = Math.max(1, Math.min(6, step));
      const isStep1Valid =
        Boolean(businessName.trim()) &&
        (industry !== "custom" || Boolean(customIndustry.trim()));
      if (target > maxUnlockedStep) return;
      if (target > 1 && !isStep1Valid) return;
      if (target > 2 && services.length === 0) return;
      setCurrentStep(target);
    },
    nextStep: () => {
      const isStep1Valid =
        Boolean(businessName.trim()) &&
        (industry !== "custom" || Boolean(customIndustry.trim()));
      if (currentStep === 1 && !isStep1Valid) return;
      if (currentStep === 2 && services.length === 0) return;
      const next = Math.min(6, currentStep + 1);
      setCurrentStep(next);
      setMaxUnlockedStep((prev) => Math.max(prev, next));
    },
    prevStep: () => setCurrentStep((s) => Math.max(1, s - 1)),

    setBusinessInfo: (info) => {
      if (info.businessName !== undefined) setBusinessName(info.businessName);
      if (info.industry !== undefined) setIndustry(info.industry);
      if (info.customIndustry !== undefined)
        setCustomIndustry(info.customIndustry);
      if (info.timezone !== undefined) setTimezone(info.timezone);
    },

    applyIndustryTemplate: (ind) => {
      const template = INDUSTRY_TEMPLATES[ind];
      const recommendedVoice =
        VOICE_PERSONAS.find((v) => v.id === template.defaultVoiceId) ||
        VOICE_PERSONAS[0];
      setIndustry(ind);
      setServices(template.defaultServices);
      setDepartments(template.defaultDepartments);
      setKnowledgeFaqs(template.defaultFaqs);
      setVoicePersona(recommendedVoice);
    },

    updateOperatingHour: (day, updates) => {
      setOperatingHours((prev) =>
        prev.map((h) => (h.day === day ? { ...h, ...updates } : h))
      );
    },

    addService: (service) => setServices((prev) => [...prev, service]),
    removeService: (id) =>
      setServices((prev) => prev.filter((s) => s.id !== id)),

    addDepartment: (dept) => setDepartments((prev) => [...prev, dept]),
    updateDepartment: (id, updates) =>
      setDepartments((prev) =>
        prev.map((d) => (d.id === id ? { ...d, ...updates } : d))
      ),
    removeDepartment: (id) =>
      setDepartments((prev) => prev.filter((d) => d.id !== id)),

    addFaq: (faq) => setKnowledgeFaqs((prev) => [...prev, faq]),
    removeFaq: (id) =>
      setKnowledgeFaqs((prev) => prev.filter((f) => f.id !== id)),

    setVoicePersona: (persona) => setVoicePersona(persona),
    setLlmModel: (provider, model) => {
      setLlmProvider(provider);
      setLlmModelState(model);
    },
    setGoogleCalendarConnected: (connected) =>
      setGoogleCalendarConnected(connected),
    setCalendarEmail: (email) => setCalendarEmail(email),
    setTelephonySetupType: (type) => setTelephonySetupType(type),
    setForwardingNumber: (num) => {
      setForwardingNumber(num);
      setIsNumberVerified(false);
    },
    setSelectedCarrierId: (id) => setSelectedCarrierId(id),
    setNumberVerified: (verified) => setIsNumberVerified(verified),
    setSipConfig: (config) =>
      setSipConfigState((prev) => ({ ...prev, ...config })),
    setPlanTier: (tier) => setPlanTier(tier),
    setPhoneCountry: (country) => setPhoneCountry(country),
    setSelectedPhoneNumber: (num) => setSelectedPhoneNumber(num),
    setProvisionedResult: (agentId, phoneNumber) => {
      setProvisionedAgentId(agentId);
      setVirtualPhoneNumber(phoneNumber);
    },
    hydrateDraft: (config, jumpToStep) => {
      if (typeof config.businessName === "string") setBusinessName(config.businessName);
      if (typeof config.industry === "string") setIndustry(config.industry as IndustryType);
      if (typeof config.customIndustry === "string") setCustomIndustry(config.customIndustry);
      if (typeof config.timezone === "string") setTimezone(config.timezone);
      if (Array.isArray(config.operatingHours)) setOperatingHours(config.operatingHours as OperatingHour[]);
      if (Array.isArray(config.services)) setServices(config.services as ServiceItem[]);
      if (Array.isArray(config.departments)) setDepartments(config.departments as DepartmentRoute[]);
      if (Array.isArray(config.knowledgeFaqs)) setKnowledgeFaqs(config.knowledgeFaqs as KnowledgeFAQ[]);
      if (config.voicePersona && typeof config.voicePersona === "object") {
        setVoicePersona(config.voicePersona as VoicePersona);
      }
      if (typeof config.llmProvider === "string") setLlmProvider(config.llmProvider as LlmProvider);
      if (typeof config.llmModel === "string") setLlmModelState(config.llmModel);
      if (typeof config.googleCalendarConnected === "boolean") {
        setGoogleCalendarConnected(config.googleCalendarConnected);
      }
      if (typeof config.calendarEmail === "string") setCalendarEmail(config.calendarEmail);
      if (typeof config.telephonySetupType === "string") {
        setTelephonySetupType(config.telephonySetupType as TelephonySetupType);
      }
      if (typeof config.forwardingNumber === "string") setForwardingNumber(config.forwardingNumber);
      if (typeof config.selectedCarrierId === "string") setSelectedCarrierId(config.selectedCarrierId);
      if (typeof config.isNumberVerified === "boolean") setIsNumberVerified(config.isNumberVerified);
      if (config.sipConfig && typeof config.sipConfig === "object") {
        setSipConfigState((prev) => ({ ...prev, ...(config.sipConfig as Partial<SipTrunkConfig>) }));
      }
      if (typeof config.planTier === "string") setPlanTier(config.planTier as PlanTier);
      if (typeof config.phoneCountry === "string") setPhoneCountry(config.phoneCountry as PhoneCountry);
      if (typeof config.selectedPhoneNumber === "string") {
        setSelectedPhoneNumber(config.selectedPhoneNumber);
      }
      setMaxUnlockedStep(6);
      if (typeof jumpToStep === "number") {
        setCurrentStep(Math.max(1, Math.min(6, jumpToStep)));
      }
    },
    resetWizard: () => {
      setCurrentStep(1);
      setMaxUnlockedStep(1);
      setBusinessName("");
      setIndustry("salon");
      setCustomIndustry("");
      setServices(initialTemplate.defaultServices);
      setDepartments(initialTemplate.defaultDepartments);
      setKnowledgeFaqs(initialTemplate.defaultFaqs);
      setVoicePersona(VOICE_PERSONAS[0]);
      setLlmProvider("openai");
      setLlmModelState("gpt-4o-mini");
      setGoogleCalendarConnected(false);
      setCalendarEmail("");
      setTelephonySetupType("new_dedicated_number");
      setForwardingNumber("");
      setIsNumberVerified(false);
      setPhoneCountry("US");
      setSelectedPhoneNumber("");
      setProvisionedAgentId(null);
      setVirtualPhoneNumber(null);
    },
  };

  const adminValue: AdminStoreState = {
    user,
    agents,
    agentsLoaded,
    vapiSyncStatus,
    isAuthenticated,
    callLogs,
    appointments,

    login: (email, bName) => {
      setIsAuthenticated(true);
      setUser((prev) =>
        prev
          ? {
              ...prev,
              email,
              businessName: bName || prev.businessName,
            }
          : {
              ...DEFAULT_ADMIN_USER,
              email,
              businessName: bName || DEFAULT_ADMIN_USER.businessName,
            }
      );
    },

    logout: () => setIsAuthenticated(false),

    selectAgent: (agentId) => {
      const found = agents.find((a) => a.id === agentId);
      if (found) {
        setUser(found);
        setAppointments([]);
        setCallLogs([]);
        if (typeof window !== "undefined") {
          window.sessionStorage.setItem("cc_selected_agent_id_v1", found.id);
        }
        void loadTenantActivity(agentId).catch(() => {});
      }
    },

    toggleAgentActive: () => {
      if (!user) return;
      const nextActive = !user.agentActive;
      setUser((prev) =>
        prev ? { ...prev, agentActive: nextActive } : null
      );
      pushTenantUpdates(user.id, { agentActive: nextActive });
    },

    updateUser: (updates) => {
      setUser((prev) => {
        if (!prev) return null;
        const merged = { ...prev, ...updates };
        setAgents((list) =>
          list.some((a) => a.id === merged.id)
            ? list.map((a) => (a.id === merged.id ? merged : a))
            : [merged, ...list]
        );
        return merged;
      });
    },

    setAdminVoicePersona: (persona) => {
      setUser((prev) => (prev ? { ...prev, voicePersona: persona } : null));
      if (user) {
        pushTenantUpdates(user.id, { voicePersona: persona });
      }
    },

    setAdminLlmModel: (provider, model) => {
      setUser((prev) =>
        prev ? { ...prev, llmProvider: provider, llmModel: model } : null
      );
      if (user) {
        pushTenantUpdates(user.id, { llmProvider: provider, llmModel: model });
      }
    },

    setAdminPlanTier: (tier) => {
      setUser((prev) => (prev ? { ...prev, planTier: tier } : null));
      if (user) {
        pushTenantUpdates(user.id, { planTier: tier });
      }
    },

    addAdminService: (service) => {
      if (!user) return;
      const nextServices = [...user.services, service];
      setUser((prev) => (prev ? { ...prev, services: nextServices } : null));
      pushTenantUpdates(user.id, { services: nextServices });
    },

    updateAdminService: (id, updates) => {
      if (!user) return;
      const nextServices = user.services.map((s) =>
        s.id === id ? { ...s, ...updates } : s
      );
      setUser((prev) => (prev ? { ...prev, services: nextServices } : null));
      pushTenantUpdates(user.id, { services: nextServices });
    },

    removeAdminService: (id) => {
      if (!user) return;
      const nextServices = user.services.filter((s) => s.id !== id);
      setUser((prev) => (prev ? { ...prev, services: nextServices } : null));
      pushTenantUpdates(user.id, { services: nextServices });
    },

    addAdminDepartment: (dept) => {
      if (!user) return;
      const nextDepartments = [...user.departments, dept];
      setUser((prev) =>
        prev ? { ...prev, departments: nextDepartments } : null
      );
      pushTenantUpdates(user.id, { departments: nextDepartments });
    },

    updateAdminDepartment: (id, updates) => {
      if (!user) return;
      const nextDepartments = user.departments.map((d) =>
        d.id === id ? { ...d, ...updates } : d
      );
      setUser((prev) =>
        prev ? { ...prev, departments: nextDepartments } : null
      );
      pushTenantUpdates(user.id, { departments: nextDepartments });
    },

    removeAdminDepartment: (id) => {
      if (!user) return;
      const nextDepartments = user.departments.filter((d) => d.id !== id);
      setUser((prev) =>
        prev ? { ...prev, departments: nextDepartments } : null
      );
      pushTenantUpdates(user.id, { departments: nextDepartments });
    },

    addAdminFaq: (faq) => {
      if (!user) return;
      const nextFaqs = [...user.knowledgeFaqs, faq];
      setUser((prev) =>
        prev ? { ...prev, knowledgeFaqs: nextFaqs } : null
      );
      pushTenantUpdates(user.id, { knowledgeFaqs: nextFaqs });
    },

    updateAdminFaq: (id, updates) => {
      if (!user) return;
      const nextFaqs = user.knowledgeFaqs.map((f) =>
        f.id === id ? { ...f, ...updates } : f
      );
      setUser((prev) =>
        prev ? { ...prev, knowledgeFaqs: nextFaqs } : null
      );
      pushTenantUpdates(user.id, { knowledgeFaqs: nextFaqs });
    },

    removeAdminFaq: (id) => {
      if (!user) return;
      const nextFaqs = user.knowledgeFaqs.filter((f) => f.id !== id);
      setUser((prev) =>
        prev ? { ...prev, knowledgeFaqs: nextFaqs } : null
      );
      pushTenantUpdates(user.id, { knowledgeFaqs: nextFaqs });
    },

    updateAdminOperatingHour: (day, updates) => {
      if (!user) return;
      const nextHours = user.operatingHours.map((h) =>
        h.day === day ? { ...h, ...updates } : h
      );
      setUser((prev) =>
        prev ? { ...prev, operatingHours: nextHours } : null
      );
      pushTenantUpdates(user.id, { operatingHours: nextHours });
    },

    activityError,
    refreshActivity: async () => {
      if (user && !user.id.startsWith("ag_demo_") && user.id !== "usr_demo_01") {
        await loadTenantActivity(user.id);
      }
    },
    updateAppointmentStatus: (id, status) => saveAppointment(id, { status }),
    rescheduleAppointment: (id, dateTime) => saveAppointment(id, { dateTime, status: "rescheduled" }),

    simulateIncomingCall: () => {
      const currentUser = user || DEFAULT_ADMIN_USER;
      void (async () => {
        try {
          const res = await ccAuthFetch(`${API_BASE_URL}/calls`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tenantId: currentUser.id }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              call: CallLogItem;
              appointment: AppointmentItem;
            };
            setCallLogs((prev) => [data.call, ...prev]);
            setAppointments((prev) => [data.appointment, ...prev]);
            return;
          }
        } catch {
          // Fall back to local simulation if API request fails
        }

        const firstService = currentUser.services[0] || {
          name: "Consultation",
          price: 85,
          durationMinutes: 45,
          staffMember: "Lead Specialist",
        };
        const randomNames = [
          "Olivia Rodrigo",
          "Liam Neeson",
          "Noah Patel",
          "Emma Stone",
          "Lucas Gray",
        ];
        const caller =
          randomNames[Math.floor(Math.random() * randomNames.length)];
        const phone = `+1 (555) ${Math.floor(
          200 + Math.random() * 700
        )}-${Math.floor(1000 + Math.random() * 9000)}`;

        const newCall: CallLogItem = {
          id: `call_${Date.now()}`,
          callerName: caller,
          callerPhone: phone,
          timestamp: "Just now",
          duration: "1m 24s",
          status: "booked",
          sentiment: "positive",
          serviceRequested: `${firstService.name} ($${firstService.price})`,
          summary: `Live simulated call: ${caller} inquired about ${
            firstService.name
          }. AI checked Google Calendar availability, confirmed Tomorrow at 2:00 PM with ${
            firstService.staffMember || "Senior Specialist"
          }, and sent SMS confirmation.`,
          transcript: [
            {
              role: "agent",
              text: `Hi! Thank you for calling ${currentUser.businessName}. This is ${currentUser.voicePersona.name}. How can I help you today?`,
            },
            {
              role: "user",
              text: `Hi! I'd like to book ${firstService.name} for tomorrow afternoon if possible.`,
            },
            {
              role: "agent",
              text: `Our ${firstService.name} is $${firstService.price} and takes ${firstService.durationMinutes} minutes. I have 2:00 PM open tomorrow with ${
                firstService.staffMember || "our specialist"
              }. Shall I lock that in for you?`,
            },
            {
              role: "user",
              text: `Yes please! My name is ${caller}.`,
            },
            {
              role: "agent",
              text: `All set, ${caller}! You are confirmed for tomorrow at 2:00 PM. I've just sent a calendar invite and SMS reminder to ${phone}.`,
            },
          ],
        };

        const newAppointment: AppointmentItem = {
          id: `apt_${Date.now()}`,
          clientName: caller,
          clientPhone: phone,
          serviceName: firstService.name,
          staffMember: firstService.staffMember || "Senior Specialist",
          dateTime: "Tomorrow, 2:00 PM",
          durationMinutes: firstService.durationMinutes,
          price: firstService.price,
          status: "confirmed",
          bookedVia: "AI Voice Receptionist",
        };

        setCallLogs((prev) => [newCall, ...prev]);
        setAppointments((prev) => [newAppointment, ...prev]);
      })();
    },

    retrySync: () => {
      if (user && vapiSyncStatus === "failed") void syncAgent(user.id);
    },

    switchDemoTenant: (preset) => {
      activityRequest.current++;
      setActivityError(null);
      const data = DEMO_TENANT_PRESETS[preset];
      const template = INDUSTRY_TEMPLATES[data.industry];
      const voice =
        VOICE_PERSONAS.find((v) => v.id === template.defaultVoiceId) ||
        VOICE_PERSONAS[0];

      setIsAuthenticated(true);
      setUser((prev) => ({
        ...(prev || DEFAULT_ADMIN_USER),
        id: preset === "clinic" ? "ag_demo_clinic" : "ag_demo_salon",
        businessName: data.businessName,
        industry: data.industry,
        virtualPhoneNumber: data.phone,
        voicePersona: voice,
        services: template.defaultServices,
        departments: template.defaultDepartments,
        knowledgeFaqs: template.defaultFaqs,
      }));
      setCallLogs(data.calls);
      setAppointments(data.appointments);
    },
  };

  return (
    <NavigationContext.Provider
      value={{
        activeView,
        navigateTo: (view) => {
          setActiveView(view);
          if (typeof window !== "undefined" && view !== "success") {
            window.sessionStorage.setItem("cc_active_view_v1", view);
          }
        },
      }}
    >
      <OnboardingContext.Provider value={onboardingValue}>
        <AdminContext.Provider value={adminValue}>
          {children}
        </AdminContext.Provider>
      </OnboardingContext.Provider>
    </NavigationContext.Provider>
  );
};

export const useOnboardingStore = (): OnboardingStoreState => {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error(
      "useOnboardingStore must be used inside CallColleagueProvider"
    );
  }
  return ctx;
};

export const useAdminStore = (): AdminStoreState => {
  const ctx = useContext(AdminContext);
  if (!ctx) {
    throw new Error("useAdminStore must be used inside CallColleagueProvider");
  }
  return ctx;
};

export const useCallColleagueNavigation = (): NavigationContextValue => {
  const ctx = useContext(NavigationContext);
  if (!ctx) {
    throw new Error(
      "useCallColleagueNavigation must be used inside CallColleagueProvider"
    );
  }
  return ctx;
};
