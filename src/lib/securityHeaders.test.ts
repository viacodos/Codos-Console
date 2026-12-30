import { describe, expect, it } from "vitest";
import { buildSecurityHeaders } from "./securityHeaders";

function toHeaderMap(headers: Array<{ key: string; value: string }>) {
  return new Map(headers.map((h) => [h.key, h.value]));
}

describe("securityHeaders", () => {
  it("builds hardened production headers without unsafe-eval or localhost origins", () => {
    const map = toHeaderMap(buildSecurityHeaders({ isDev: false }));
    const csp = map.get("Content-Security-Policy") ?? "";

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).toContain("https://accounts.google.com");
    expect(csp).toContain("https://c.daily.co");
    expect(csp).toContain("https://api.vapi.ai");
    expect(csp).toContain("wss://*.vapi.ai");
    expect(csp).toContain("https://*.daily.co");
    expect(csp).toContain("wss://*.daily.co");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("localhost");

    expect(map.get("X-Content-Type-Options")).toBe("nosniff");
    expect(map.get("X-Frame-Options")).toBe("DENY");
    expect(map.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(map.get("Permissions-Policy")).toContain("microphone=(self)");
    expect(map.get("Permissions-Policy")).toContain("camera=()");
    expect(map.get("Cross-Origin-Opener-Policy")).toBe(
      "same-origin-allow-popups"
    );
    expect(map.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains; preload"
    );
  });

  it("includes dev allowances and custom API origin in development mode", () => {
    const map = toHeaderMap(
      buildSecurityHeaders({
        isDev: true,
        apiBaseUrl: "https://api.example.com/api/v1",
      })
    );
    const csp = map.get("Content-Security-Policy") ?? "";

    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("http://localhost:8000");
    expect(csp).toContain("http://127.0.0.1:8000");
    expect(csp).toContain("ws://localhost:3000");
    expect(csp).toContain("ws://127.0.0.1:3000");
    expect(csp).toContain("https://api.example.com");
    expect(csp).not.toContain("https://api.example.com/api/v1");
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(map.has("Strict-Transport-Security")).toBe(false);
  });

  it("ignores invalid or non-http API base URLs", () => {
    const map = toHeaderMap(
      buildSecurityHeaders({
        isDev: false,
        apiBaseUrl: "javascript:alert(1)",
      })
    );
    const csp = map.get("Content-Security-Policy") ?? "";

    expect(csp).not.toContain("javascript:");
  });
});
