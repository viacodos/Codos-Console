export function normalizeApiV1Base(base: string): string {
  const trimmed = base.replace(/\/+$/, "");
  return `${trimmed.replace(/\/api\/v1$/i, "")}/api/v1`;
}

export const backendApiV1Base = normalizeApiV1Base(
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000"
);

export function toAbsoluteApiUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const normalizedPath = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://console.viacodos.com";
  return `${origin}${normalizedPath}`;
}
