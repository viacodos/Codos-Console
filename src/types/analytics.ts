export type AnalyticsService = "overview" | "voice" | "skybeak" | "marketplace";
export type AlertService = "voice" | "skybeak" | "marketplace";
export type ThresholdType = "percent" | "absolute";
export type ChannelFilter = "all" | "web_chat" | "external_api";
export type AlertSeverity = "warning" | "critical" | "exhausted";

export type DatePreset =
  | "today"
  | "last_7_days"
  | "last_30_days"
  | "last_90_days"
  | "this_month"
  | "previous_month"
  | "custom";

export interface AnalyticsPeriod {
  start: string;
  end: string;
  timezone: string;
}

export interface BalancesSnapshot {
  minutes: number | null;
  minutesAllocation: number | null;
  minutesUsedInCycle: number | null;
  minutesPlanLimit: number | null;
  minutesRechargeRemaining: number | null;
  minutesCycleStart: string | null;
  tokens: number | null;
  tokensAllocation: number | null;
  tokensAsOf: string | null;
  prepaidCents: number | null;
}

export interface ServiceAvailability {
  voice: boolean;
  skybeak: boolean;
  marketplace: boolean;
  marketplaceLedger: boolean;
}

export interface CoverageWindowDetail {
  status: "full" | "partial" | "unavailable";
  trackingStartedAt: string | null;
  coveredStart: string | null;
  coveredEnd: string | null;
  knownGaps: Array<{ start?: string; end?: string; reason?: string }>;
}

export interface MetricCoverage {
  voiceDirection: boolean;
  skybeakFailures: boolean;
  gatewayRejections: boolean;
  voiceDirectionDetail?: CoverageWindowDetail | null;
  skybeakFailuresDetail?: CoverageWindowDetail | null;
  gatewayRejectionsDetail?: CoverageWindowDetail | null;
}

export interface DailyUsagePoint {
  date: string;
  voiceMinutes: number | null;
  aiTokens: number | null;
  apiRequests: number | null;
  marketplaceCents: number | null;
}

export interface UsageAlertItem {
  service: AlertService;
  serviceLabel: string;
  severity: AlertSeverity;
  remaining: number | null;
  remainingDisplay: string;
  allocation: number | null;
  thresholdType: ThresholdType;
  usingFallback: boolean;
  warningThreshold: number;
  criticalThreshold: number;
  triggeredThresholdDisplay: string | null;
  unit: string;
  message: string;
}

export interface VoiceDailyPoint {
  date: string;
  calls: number;
  billedMinutes: number;
  booked: number;
  transferred: number;
  other: number;
  unknown: number;
}

export interface VoiceAgentRow {
  agentId: string;
  agentName: string;
  active: boolean;
  totalCalls: number;
  billedMinutes: number;
  bookedCalls: number;
  transferredCalls: number;
  bookingConversion: number | null;
  averageDurationSeconds: number | null;
}

export interface VoiceAnalyticsData {
  available: boolean;
  totalCalls: number;
  billedMinutes: number;
  averageDurationSeconds: number | null;
  estimatedDurationCalls: number;
  bookedCalls: number;
  bookingConversion: number | null;
  transferredCalls: number;
  otherOutcomeCalls: number;
  unknownOutcomeCalls: number;
  appointmentsCount: number;
  appointmentsNote: string;
  simulatedExcludedCount: number;
  archivedMinutesInPeriod: number;
  archivedMinutesTotal: number;
  archivedNote: string | null;
  timestampBasis: "recorded" | "started_at";
  outcomes: {
    booked: number;
    transferred: number;
    other: number;
    unknown: number;
  };
  daily: VoiceDailyPoint[];
  hourlyActivity: Array<{ hour: number; calls: number }>;
  byAgent: VoiceAgentRow[];
  agents: Array<{ id: string; name: string; active: boolean }>;
  inboundCalls: number | null;
  outboundCalls: number | null;
  unknownDirectionCalls: number | null;
  confirmedAnsweredInboundCalls: number | null;
  confirmedMissedInboundCalls: number | null;
  unknownInboundOutcomeCalls: number | null;
  answerRate: number | null;
  missedRate: number | null;
  transferAttemptedCalls: number | null;
  transferCompletedCalls: number | null;
  transferCompletionRate: number | null;
  directionCoverage: CoverageWindowDetail | null;
}

export interface SkyBeakDailyPoint {
  date: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  averageLatencyMs: number | null;
  failedRequests: number | null;
  successRate: number | null;
}

export interface SkyBeakModelRow {
  modelId: string;
  modelName: string;
  isDeleted: boolean;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  averageLatencyMs: number | null;
  failedRequests: number | null;
  successRate: number | null;
}

export interface SkyBeakAnalyticsData {
  available: boolean;
  recordedRequests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  averageLatencyMs: number | null;
  latencyLabel: string;
  failedRequests: number | null;
  successRate: number | null;
  failureCategories: Record<string, number> | null;
  failureCoverage: CoverageWindowDetail | null;
  failureNote: string | null;
  daily: SkyBeakDailyPoint[];
  byModel: SkyBeakModelRow[];
  models: Array<{ id: string; name: string; isDeleted: boolean }>;
  channel: ChannelFilter;
}

export interface MarketplaceDailyPoint {
  date: string;
  requests: number;
  successfulRequests: number;
  clientErrorRequests: number;
  serverErrorRequests: number;
  otherStatusRequests: number;
  averageLatencyMs: number | null;
  consumedCents: number | null;
}

export interface MarketplaceProductRow {
  productId: string;
  productName: string;
  requests: number;
  successfulRequests: number;
  clientErrorRequests: number;
  serverErrorRequests: number;
  failedRequests: number;
  otherStatusRequests: number;
  successRate: number | null;
  averageLatencyMs: number | null;
  consumedCents: number | null;
}

export interface MarketplaceAnalyticsData {
  available: boolean;
  ledgerAvailable: boolean;
  recordedRequests: number;
  successfulRequests: number;
  clientErrorRequests: number;
  serverErrorRequests: number;
  failedRequests: number;
  otherStatusRequests: number;
  upstream429Requests: number;
  successRate: number | null;
  averageLatencyMs: number | null;
  consumedCents: number | null;
  unattributedConsumedCents: number | null;
  unattributedNote: string | null;
  daily: MarketplaceDailyPoint[];
  byProduct: MarketplaceProductRow[];
  products: Array<{ id: string; name: string }>;
  gatewayRejectionsTotal: number | null;
  rejectionsByCategory: Record<string, number> | null;
  rejectionCoverage: CoverageWindowDetail | null;
}

export interface AnalyticsSnapshot {
  period: AnalyticsPeriod;
  service: AnalyticsService;
  generatedAt: string;
  balancesSnapshotAt: string;
  balances: BalancesSnapshot;
  availability: ServiceAvailability;
  voice: VoiceAnalyticsData | null;
  skybeak: SkyBeakAnalyticsData | null;
  marketplace: MarketplaceAnalyticsData | null;
  dailyUsage: DailyUsagePoint[];
  alerts: UsageAlertItem[];
  coverage: MetricCoverage;
}

export interface ServicePreference {
  service: AlertService;
  dashboardEnabled: boolean;
  emailEnabled: boolean;
  thresholdType: ThresholdType;
  warningThreshold: number;
  criticalThreshold: number;
  fallbackWarning?: number;
  fallbackCritical?: number;
  unit?: string;
}

export interface PreferencesResponse {
  preferences: ServicePreference[];
  email: string;
  emailVerified: boolean;
  emailDeliveryConfigured: boolean;
  emailDeliveryUnavailableReason: string | null;
}

export interface AnalyticsFilters {
  service: AnalyticsService;
  preset: DatePreset;
  start: string;
  end: string;
  timezone: string;
  agentId: string;
  modelId: string;
  productId: string;
  channel: ChannelFilter;
}
