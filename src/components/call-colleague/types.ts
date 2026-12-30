export type IndustryType = "salon" | "clinic" | "travel" | "legal" | "custom";

export type PlanTier = "starter" | "growth" | "enterprise";

export type BillingCycle = "monthly" | "annual";

export interface RechargePack {
  id: string;
  name: string;
  minutes: number;
  approxCalls: number;
  price: number;
  effectiveRate: string;
  badge?: string;
  description: string;
}

export type TelephonySetupType =
  | "new_dedicated_number"
  | "call_forwarding"
  | "sip_pbx_trunk";

export type PhoneCountry = "US" | "GB" | "AU";
export type PhoneNumberType = "local" | "mobile" | "tollfree";

export interface AvailablePhoneNumber {
  phoneNumber: string;
  friendlyName: string;
  locality: string;
  region: string;
  country: PhoneCountry;
  numberType: PhoneNumberType;
  monthlyPrice: string;
  requiresBundle: boolean;
  capabilities?: { voice?: boolean; sms?: boolean };
}

export interface ByoTwilioConfig {
  accountSid: string;
  authToken: string;
  phoneNumber: string;
}

export interface OperatingHour {
  day: string;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
}

export interface ServiceItem {
  id: string;
  name: string;
  staffMember?: string;
  price: number;
  durationMinutes: number;
  description: string;
}

export interface DepartmentRoute {
  id: string;
  name: string;
  phoneNumber: string;
  description: string;
  keypadDigit?: string;
}

export interface KnowledgeFAQ {
  id: string;
  question: string;
  answer: string;
  category: "policy" | "parking" | "pricing" | "general";
}

export interface VoicePersona {
  id: string;
  name: string;
  gender: string;
  accent: string;
  tone: string;
  previewText: string;
}

export type LlmProvider = "openai" | "anthropic" | "google" | "groq";

export interface LlmModelOption {
  id: string;
  provider: LlmProvider;
  model: string;
  name: string;
  badge: string;
  latency: string;
  tierHint: string;
  minPlanTier?: PlanTier;
  description: string;
}

export interface SipTrunkConfig {
  sipUri: string;
  authUsername: string;
  transport: "UDP" | "TCP" | "TLS";
}

export interface CarrierForwardingGuide {
  id: string;
  name: string;
  country: string;
  forwardAll: string;
  forwardBusyNoAnswer: string;
  cancelForwarding: string;
}

export interface AgentProvisionPayload {
  businessName: string;
  industry: IndustryType;
  customIndustry?: string;
  timezone: string;
  operatingHours: OperatingHour[];
  services: ServiceItem[];
  departments: DepartmentRoute[];
  knowledgeFaqs: KnowledgeFAQ[];
  voicePersona: VoicePersona;
  llmProvider?: LlmProvider;
  llmModel?: string;
  googleCalendarConnected: boolean;
  calendarEmail: string;
  telephonySetupType: TelephonySetupType;
  forwardingNumber: string;
  selectedCarrierId: string;
  isNumberVerified: boolean;
  sipConfig: SipTrunkConfig;
  planTier: PlanTier;
  phoneCountry?: PhoneCountry;
  selectedPhoneNumber?: string;
  byoTwilio?: ByoTwilioConfig;
}

export interface ProvisionResponse {
  agentId: string;
  virtualPhoneNumber: string;
  sipEndpointUri?: string;
  status: "active" | "provisioning";
}

export interface CallLogItem {
  id: string;
  createdAt?: string;
  billedMinutes?: number;
  callerName: string;
  callerPhone: string;
  timestamp: string;
  duration: string;
  status: "booked" | "transferred" | "completed" | "missed";
  sentiment: "positive" | "neutral" | "urgent";
  summary: string;
  serviceRequested?: string;
  recordingUrl?: string;
  transcript: { role: "agent" | "user"; text: string }[];
}

export interface AppointmentItem {
  smsConsent?: boolean;
  reminderState?: string | null;
  startsUtc?: string | null;
  id: string;
  clientName: string;
  clientPhone: string;
  serviceName: string;
  staffMember: string;
  dateTime: string;
  durationMinutes: number;
  price: number;
  status: "confirmed" | "rescheduled" | "cancelled";
  bookedVia: "AI Voice Receptionist" | "Manual";
}

export interface AdminUser {
  id: string;
  googleCalendarConnected?: boolean;
  googleCalendarConfigured?: boolean;
  calendarEmail?: string;
  email: string;
  businessName: string;
  industry: IndustryType;
  customIndustry?: string;
  virtualPhoneNumber: string;
  forwardingNumber?: string;
  telephonySetupType?: TelephonySetupType;
  selectedCarrierId?: string;
  isNumberVerified?: boolean;
  phoneCountry?: PhoneCountry;
  rechargeMinutesBalance?: number;
  agentActive: boolean;
  planTier: PlanTier;
  timezone: string;
  voicePersona: VoicePersona;
  llmProvider?: LlmProvider;
  llmModel?: string;
  services: ServiceItem[];
  departments: DepartmentRoute[];
  knowledgeFaqs: KnowledgeFAQ[];
  operatingHours: OperatingHour[];
}

export interface MinuteRechargeEntry {
  id: string;
  tenantId: string;
  packId: string;
  packName: string;
  minutes: number;
  priceUsd: number;
  expiresAt: string;
  createdAt: string;
}

export interface CustomerUsageSummary {
  tenantId: string;
  userId?: string;
  canOpenCustomer?: boolean;
  businessName: string;
  industry: IndustryType;
  customIndustry?: string;
  email: string;
  virtualPhoneNumber: string;
  agentActive: boolean;
  planTier: PlanTier;
  planLabel: string;
  monthlyPrice: number;
  annualMonthlyPrice: number;
  month: string;
  totalCalls: number;
  bookedCalls: number;
  transferredCalls: number;
  missedCalls: number;
  conversionRate: number;
  totalTalkSeconds: number;
  exactTalkMinutes: number;
  billedMinutes: number;
  realBilledMinutes?: number;
  accountBalance?: {
    usedMinutes: number;
    effectiveLimitMinutes: number;
    remainingMinutes: number;
    rechargeMinutesBalance: number;
    overageMinutes: number;
    exhausted: boolean;
  };
  simulatedCalls?: number;
  planLimitMinutes: number;
  rechargeMinutesBalance: number;
  effectiveLimitMinutes: number;
  remainingMinutes: number;
  overageMinutes: number;
  overageRate: number;
  overageCostUsd: number;
  usagePct: number;
  creditLimitReached?: boolean;
  alertLevel: "ok" | "warning" | "exceeded";
  capturedBookingValueUsd: number;
  estimatedRevenueUsd: number;
  estimatedWholesaleCostUsd: number;
  estimatedMarginUsd: number;
}

export interface PlatformUsageTotals {
  totalCustomers: number;
  activeCustomers: number;
  totalCalls: number;
  totalBookedCalls: number;
  totalBilledMinutes: number;
  totalOverageMinutes: number;
  totalOverageCostUsd: number;
  totalPlanMrrUsd: number;
  totalEstimatedRevenueUsd: number;
  totalEstimatedWholesaleCostUsd: number;
  totalEstimatedMarginUsd: number;
  customersAtOrOverWarning: number;
}

export interface PlatformUsageSummary {
  month: string;
  availableMonths: string[];
  totals: PlatformUsageTotals;
  customers: CustomerUsageSummary[];
}

export interface CallColleagueSubscriptionRow {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  plan: string;
  status: "active" | "pending_billing";
  hasDraft: boolean;
  draftBusinessName: string;
  draftUpdatedAt: string;
  createdAt: string;
}

export type CallColleagueView =
  | "onboarding"
  | "success"
  | "login"
  | "dashboard";
