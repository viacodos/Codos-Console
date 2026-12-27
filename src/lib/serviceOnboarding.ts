export type ServiceType = "skybeak" | "call_colleague";
export type PlanSelection = { status: "active" | "pending_billing"; plan: string; serviceType: ServiceType };

type AuthRequest = (path: string, init?: RequestInit) => Promise<Response>;

async function readError(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null) as { detail?: string | { msg?: string }[] } | null;
  const detail = body?.detail;
  const error = new Error((typeof detail === "string" ? detail : Array.isArray(detail) ? detail[0]?.msg : null) || `Request failed (${response.status})`);
  (error as Error & { status?: number }).status = response.status;
  return error;
}

export function needsAuthentication(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 401 || status === 403;
}

export async function saveServiceSelection(request: AuthRequest, service: ServiceType, plan: string): Promise<PlanSelection> {
  const response = await request(`/users/me/onboard/${service}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan }),
  });
  if (!response.ok) throw await readError(response);
  const data = await response.json().catch(() => null) as { subscription?: { service_type?: string; plan?: string; status?: string } } | null;
  const subscription = data?.subscription;
  if (subscription?.service_type !== service || subscription.plan !== plan ||
      (subscription.status !== "active" && subscription.status !== "pending_billing")) {
    throw new Error("The service plan could not be confirmed. Please retry.");
  }
  return { status: subscription.status, plan: subscription.plan, serviceType: service };
}

export async function saveCallColleagueDraft(request: AuthRequest, configuration: Record<string, unknown>): Promise<void> {
  const response = await request("/users/me/call-colleague-draft", {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ configuration }),
  });
  if (!response.ok) throw await readError(response);
}

export type CallColleagueDraft = { plan: string; configuration: Record<string, unknown>; updated_at: string };

export async function loadCallColleagueDraft(request: AuthRequest): Promise<CallColleagueDraft | null> {
  const response = await request("/users/me/call-colleague-draft");
  if (response.status === 404) return null;
  if (!response.ok) throw await readError(response);
  return response.json() as Promise<CallColleagueDraft>;
}
