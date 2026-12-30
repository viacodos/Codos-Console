export const ACCESS_TOKEN_KEY = "codos_access_token";

type SessionExpiredListener = (tokenUsed?: string) => void;

const listeners = new Set<SessionExpiredListener>();

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  if (typeof atob === "function") {
    return atob(padded);
  }
  return Buffer.from(padded, "base64").toString("utf8");
}

export function parseJwtExpiryMs(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2 || !parts[1]) return null;
    const payload = JSON.parse(decodeBase64Url(parts[1])) as { exp?: unknown };
    return typeof payload.exp === "number" && Number.isFinite(payload.exp)
      ? payload.exp * 1000
      : null;
  } catch {
    return null;
  }
}

export function isTokenCurrent(token: string, nowMs = Date.now()): boolean {
  const expMs = parseJwtExpiryMs(token);
  return expMs !== null && expMs > nowMs;
}

export function extractBearerToken(headers?: HeadersInit): string | null {
  if (!headers) return null;
  let value: string | null = null;
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    value = headers.get("authorization");
  } else if (Array.isArray(headers)) {
    const match = headers.find(([key]) => key.toLowerCase() === "authorization");
    value = match ? match[1] : null;
  } else {
    const record = headers as Record<string, string | undefined>;
    const key = Object.keys(record).find((k) => k.toLowerCase() === "authorization");
    value = key ? record[key] ?? null : null;
  }
  if (!value) return null;
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  return match ? match[1].trim() : null;
}

function extractPathname(input: RequestInfo | URL): string {
  let raw = "";
  if (typeof input === "string") raw = input;
  else if (typeof URL !== "undefined" && input instanceof URL) raw = input.href;
  else if (typeof Request !== "undefined" && input instanceof Request) raw = input.url;

  try {
    return new URL(raw, "http://localhost").pathname;
  } catch {
    return raw.split("?")[0] || "";
  }
}

export function shouldTriggerSessionExpiry(
  input: RequestInfo | URL,
  headers: HeadersInit | undefined,
  storedToken: string | null
): boolean {
  if (!storedToken) return false;
  const pathname = extractPathname(input);
  if (
    pathname.includes("/admin/") ||
    pathname.endsWith("/admin") ||
    pathname.includes("/auth/")
  ) {
    return false;
  }
  const requestToken =
    extractBearerToken(headers) ??
    (typeof Request !== "undefined" && input instanceof Request
      ? extractBearerToken(input.headers)
      : null);
  return requestToken === storedToken;
}

export function notifySessionExpired(tokenUsed?: string): void {
  listeners.forEach((listener) => {
    try {
      listener(tokenUsed);
    } catch {
      // Keep notifying remaining listeners.
    }
  });
}

export function subscribeSessionExpired(listener: SessionExpiredListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
