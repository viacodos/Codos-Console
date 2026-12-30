export interface SecurityHeadersOptions {
  isDev?: boolean;
  apiBaseUrl?: string;
}

export interface ResponseHeader {
  key: string;
  value: string;
}

function extractOrigin(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function unique(values: Array<string | null | undefined | false>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of values) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}

export function buildContentSecurityPolicy(
  options: SecurityHeadersOptions = {}
): string {
  const isDev = options.isDev ?? process.env.NODE_ENV !== "production";
  const apiOrigin = extractOrigin(
    options.apiBaseUrl ?? process.env.NEXT_PUBLIC_API_BASE_URL
  );

  const scriptSrc = unique([
    "'self'",
    "'unsafe-inline'",
    isDev && "'unsafe-eval'",
    "https://accounts.google.com",
    "https://c.daily.co",
  ]);

  const connectSrc = unique([
    "'self'",
    "https://accounts.google.com",
    "https://api.vapi.ai",
    "wss://*.vapi.ai",
    "https://*.daily.co",
    "wss://*.daily.co",
    apiOrigin,
    isDev && "http://localhost:8000",
    isDev && "http://127.0.0.1:8000",
    isDev && "ws://localhost:3000",
    isDev && "ws://127.0.0.1:3000",
  ]);

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "form-action 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "style-src 'self' 'unsafe-inline' https://accounts.google.com",
    "img-src 'self' data: blob: https://lh3.googleusercontent.com https://*.googleusercontent.com",
    "font-src 'self' data:",
    `connect-src ${connectSrc.join(" ")}`,
    "frame-src 'self' https://accounts.google.com https://*.daily.co",
    "media-src 'self' blob: mediastream:",
    "worker-src 'self' blob:",
  ];

  if (!isDev) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}

export function buildSecurityHeaders(
  options: SecurityHeadersOptions = {}
): ResponseHeader[] {
  const isDev = options.isDev ?? process.env.NODE_ENV !== "production";

  const headers: ResponseHeader[] = [
    {
      key: "Content-Security-Policy",
      value: buildContentSecurityPolicy({ ...options, isDev }),
    },
    {
      key: "X-Content-Type-Options",
      value: "nosniff",
    },
    {
      key: "X-Frame-Options",
      value: "DENY",
    },
    {
      key: "Referrer-Policy",
      value: "strict-origin-when-cross-origin",
    },
    {
      key: "Permissions-Policy",
      value:
        "camera=(), geolocation=(), payment=(), usb=(), interest-cohort=(), microphone=(self)",
    },
    {
      key: "Cross-Origin-Opener-Policy",
      value: "same-origin-allow-popups",
    },
  ];

  if (!isDev) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  }

  return headers;
}
