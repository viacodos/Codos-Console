import { describe, expect, it, vi } from "vitest";
import { saveCallColleagueDraft, saveServiceSelection } from "./serviceOnboarding";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});

describe("service onboarding", () => {
  it("records the selected plan without calling any payment endpoint", async () => {
    const request = vi.fn(async (_path: string, _init?: RequestInit) => json({ subscription: {
      service_type: "skybeak", plan: "pro", status: "pending_billing",
    } }));
    await expect(saveServiceSelection(request, "skybeak", "pro")).resolves.toEqual({
      serviceType: "skybeak", plan: "pro", status: "pending_billing",
    });
    expect(request.mock.calls).toHaveLength(1);
    expect(request.mock.calls[0][0]).toBe("/users/me/onboard/skybeak");
  });

  it("saves Call Colleague setup separately from the plan", async () => {
    const request = vi.fn(async (_path: string, _init?: RequestInit) => json({ status: "saved" }));
    await saveCallColleagueDraft(request, { businessName: "Example", planTier: "starter" });
    expect(request.mock.calls).toHaveLength(1);
    expect(request.mock.calls[0][0]).toBe("/users/me/call-colleague-draft");
  });
});
