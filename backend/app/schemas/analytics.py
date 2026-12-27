"""Typed Pydantic schemas for Usage & Analytics API responses and requests."""

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


AnalyticsService = Literal["overview", "voice", "skybeak", "marketplace"]
AlertService = Literal["voice", "skybeak", "marketplace"]
ThresholdType = Literal["percent", "absolute"]
ChannelFilter = Literal["all", "web_chat", "external_api"]


class AnalyticsPeriod(BaseModel):
    start: str
    end: str
    timezone: str


class BalancesSnapshot(BaseModel):
    minutes: Optional[int] = None
    minutesAllocation: Optional[int] = None
    minutesUsedInCycle: Optional[int] = None
    minutesPlanLimit: Optional[int] = None
    minutesRechargeRemaining: Optional[int] = None
    minutesCycleStart: Optional[str] = None
    tokens: Optional[int] = None
    tokensAllocation: Optional[int] = None
    tokensAsOf: Optional[str] = None
    prepaidCents: Optional[int] = None


class ServiceAvailability(BaseModel):
    voice: bool
    skybeak: bool
    marketplace: bool
    marketplaceLedger: bool


class CoverageWindowDetail(BaseModel):
    status: Literal["full", "partial", "unavailable"]
    trackingStartedAt: Optional[str] = None
    coveredStart: Optional[str] = None
    coveredEnd: Optional[str] = None
    knownGaps: list[dict[str, Any]] = Field(default_factory=list)


class MetricCoverage(BaseModel):
    voiceDirection: bool = False
    skybeakFailures: bool = False
    gatewayRejections: bool = False
    voiceDirectionDetail: Optional[CoverageWindowDetail] = None
    skybeakFailuresDetail: Optional[CoverageWindowDetail] = None
    gatewayRejectionsDetail: Optional[CoverageWindowDetail] = None


class DailyUsagePoint(BaseModel):
    date: str
    voiceMinutes: Optional[int] = None
    aiTokens: Optional[int] = None
    apiRequests: Optional[int] = None
    marketplaceCents: Optional[int] = None


class UsageAlertItem(BaseModel):
    service: AlertService
    serviceLabel: str
    severity: Literal["warning", "critical", "exhausted"]
    remaining: Optional[int] = None
    remainingDisplay: str
    allocation: Optional[int] = None
    thresholdType: ThresholdType
    usingFallback: bool = False
    warningThreshold: int
    criticalThreshold: int
    triggeredThresholdDisplay: Optional[str] = None
    unit: str
    message: str


class AnalyticsSnapshotResponse(BaseModel):
    period: AnalyticsPeriod
    service: AnalyticsService
    generatedAt: str
    balancesSnapshotAt: str
    balances: BalancesSnapshot
    availability: ServiceAvailability
    voice: Optional[dict[str, Any]] = None
    skybeak: Optional[dict[str, Any]] = None
    marketplace: Optional[dict[str, Any]] = None
    dailyUsage: list[DailyUsagePoint]
    alerts: list[UsageAlertItem]
    coverage: MetricCoverage


class ServicePreferenceSchema(BaseModel):
    service: AlertService
    dashboardEnabled: bool
    emailEnabled: bool
    thresholdType: ThresholdType
    warningThreshold: int = Field(gt=0)
    criticalThreshold: int = Field(gt=0)
    fallbackWarning: Optional[int] = None
    fallbackCritical: Optional[int] = None
    unit: Optional[str] = None


class UpdatePreferenceItem(BaseModel):
    service: AlertService
    dashboardEnabled: bool = True
    emailEnabled: bool = False
    thresholdType: ThresholdType
    warningThreshold: int = Field(gt=0)
    criticalThreshold: int = Field(gt=0)


class UpdatePreferencesRequest(BaseModel):
    preferences: list[UpdatePreferenceItem] = Field(min_length=1, max_length=3)


class PreferencesResponse(BaseModel):
    preferences: list[ServicePreferenceSchema]
    email: str
    emailVerified: bool
    emailDeliveryConfigured: bool
    emailDeliveryUnavailableReason: Optional[str] = None


class AlertsResponse(BaseModel):
    alerts: list[UsageAlertItem]
    balancesSnapshotAt: str
    emailDeliveryConfigured: bool


class EmailVerificationConfirmRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)


class EmailVerificationStatusResponse(BaseModel):
    email: str
    emailVerified: bool
    message: str
    expiresAt: Optional[str] = None
