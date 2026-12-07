export function normalizeApiV1Base(base: string): string {
  const trimmed = base.replace(/\/+$/, "");
  return `${trimmed.replace(/\/api\/v1$/i, "")}/api/v1`;
}

export const backendApiV1Base = normalizeApiV1Base(
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000"
);
