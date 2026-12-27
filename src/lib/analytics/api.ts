import type {
  AnalyticsFilters,
  AnalyticsSnapshot,
  PreferencesResponse,
  ServicePreference,
  UsageAlertItem,
} from "@/types/analytics";

export class AnalyticsApiError extends Error {
  status: number;
  retryAfter?: string | null;

  constructor(message: string, status: number, retryAfter?: string | null) {
    super(message);
    this.name = "AnalyticsApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

type AuthRequest = (path: string, init?: RequestInit) => Promise<Response>;

async function parseError(response: Response): Promise<AnalyticsApiError> {
  let detail = "Unable to load analytics right now. Please try again.";
  try {
    const body = (await response.json()) as { detail?: string | Array<{ msg?: string }> };
    if (typeof body.detail === "string" && body.detail.trim()) {
      detail = body.detail;
    } else if (Array.isArray(body.detail) && body.detail[0]?.msg) {
      detail = body.detail[0].msg;
    }
  } catch {
    // Keep generic message.
  }
  if (response.status === 401) {
    return new AnalyticsApiError("Your session has expired. Please sign in again.", 401);
  }
  if (response.status === 429) {
    const retry = response.headers.get("Retry-After");
    return new AnalyticsApiError(
      retry
        ? `Too many requests. Please wait ${retry} seconds and retry.`
        : "Too many requests. Please wait a moment and retry.",
      429,
      retry
    );
  }
  return new AnalyticsApiError(detail, response.status);
}

export async function fetchAnalyticsSnapshot(
  request: AuthRequest,
  filters: AnalyticsFilters,
  signal?: AbortSignal
): Promise<AnalyticsSnapshot> {
  const params = new URLSearchParams({
    start: filters.start,
    end: filters.end,
    timezone: filters.timezone,
    service: filters.service,
  });
  if (filters.service === "voice" && filters.agentId) {
    params.set("agent_id", filters.agentId);
  }
  if (filters.service === "skybeak") {
    if (filters.modelId) params.set("model_id", filters.modelId);
    if (filters.channel && filters.channel !== "all") params.set("channel", filters.channel);
  }
  if (filters.service === "marketplace" && filters.productId) {
    params.set("product_id", filters.productId);
  }

  const response = await request(`/users/me/analytics?${params.toString()}`, { signal });
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as AnalyticsSnapshot;
}

export async function fetchAnalyticsPreferences(
  request: AuthRequest
): Promise<PreferencesResponse> {
  const response = await request("/users/me/analytics/preferences");
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as PreferencesResponse;
}

export async function updateAnalyticsPreferences(
  request: AuthRequest,
  preferences: Array<{
    service: ServicePreference["service"];
    dashboardEnabled: boolean;
    emailEnabled: boolean;
    thresholdType: ServicePreference["thresholdType"];
    warningThreshold: number;
    criticalThreshold: number;
  }>
): Promise<PreferencesResponse> {
  const response = await request("/users/me/analytics/preferences", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preferences }),
  });
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as PreferencesResponse;
}

export async function fetchAnalyticsAlerts(
  request: AuthRequest
): Promise<{ alerts: UsageAlertItem[]; balancesSnapshotAt: string; emailDeliveryConfigured: boolean }> {
  const response = await request("/users/me/analytics/alerts");
  if (!response.ok) throw await parseError(response);
  return await response.json();
}

export async function requestEmailVerification(
  request: AuthRequest
): Promise<{ email: string; emailVerified: boolean; message: string; expiresAt: string | null }> {
  const response = await request("/users/me/email-verification/request", { method: "POST" });
  if (!response.ok) throw await parseError(response);
  return await response.json();
}

export async function confirmEmailVerification(
  request: AuthRequest,
  token: string
): Promise<{ email: string; emailVerified: boolean; message: string; expiresAt: string | null }> {
  const response = await request("/users/me/email-verification/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!response.ok) throw await parseError(response);
  return await response.json();
}
