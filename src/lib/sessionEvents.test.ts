import { describe, expect, it, vi } from "vitest";
import {
  extractBearerToken,
  isTokenCurrent,
  notifySessionExpired,
  parseJwtExpiryMs,
  shouldTriggerSessionExpiry,
  subscribeSessionExpired,
} from "./sessionEvents";

function makeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.sig`;
}

describe("sessionEvents", () => {
  it("parses JWT expiration timestamps and checks currency", () => {
    const nowMs = 1_700_000_000_000;
    const future = makeJwt({ exp: Math.floor(nowMs / 1000) + 60 });
    const expired = makeJwt({ exp: Math.floor(nowMs / 1000) - 60 });
    const noExp = makeJwt({ sub: "user-1" });

    expect(parseJwtExpiryMs(future)).toBe((Math.floor(nowMs / 1000) + 60) * 1000);
    expect(isTokenCurrent(future, nowMs)).toBe(true);
    expect(isTokenCurrent(expired, nowMs)).toBe(false);
    expect(parseJwtExpiryMs(noExp)).toBeNull();
    expect(isTokenCurrent(noExp, nowMs)).toBe(false);
    expect(parseJwtExpiryMs("not-a-jwt")).toBeNull();
    expect(isTokenCurrent("not-a-jwt", nowMs)).toBe(false);
  });

  it("extracts Bearer tokens from plain objects, tuples, and Headers", () => {
    expect(extractBearerToken({ Authorization: "Bearer abc.def.ghi" })).toBe("abc.def.ghi");
    expect(extractBearerToken({ authorization: "bearer token-1" })).toBe("token-1");
    expect(extractBearerToken([["Authorization", "Bearer tuple-tok"]])).toBe("tuple-tok");
    expect(extractBearerToken(new Headers({ Authorization: "Bearer hdr-tok" }))).toBe("hdr-tok");
    expect(extractBearerToken({ "Content-Type": "application/json" })).toBeNull();
    expect(extractBearerToken(undefined)).toBeNull();
  });

  it("triggers expiry only for matching customer tokens outside admin/auth routes", () => {
    const token = "customer-token";
    const auth = { Authorization: `Bearer ${token}` };

    expect(shouldTriggerSessionExpiry("/api/v1/agents", auth, token)).toBe(true);
    expect(
      shouldTriggerSessionExpiry("https://codos-console-three.vercel.app/api/v1/skybeak/models", auth, token)
    ).toBe(true);
    expect(
      shouldTriggerSessionExpiry("/api/v1/admin/call-colleague/usage/summary", auth, token)
    ).toBe(false);
    expect(shouldTriggerSessionExpiry("/api/v1/auth/login", auth, token)).toBe(false);
    expect(shouldTriggerSessionExpiry("/api/v1/agents", { Authorization: "Bearer other" }, token)).toBe(
      false
    );
    expect(shouldTriggerSessionExpiry("/api/v1/agents", undefined, token)).toBe(false);
    expect(shouldTriggerSessionExpiry("/api/v1/agents", auth, null)).toBe(false);
  });

  it("notifies subscribers until unsubscribed", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSessionExpired(listener);

    notifySessionExpired("tok-1");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith("tok-1");

    unsubscribe();
    notifySessionExpired("tok-2");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
