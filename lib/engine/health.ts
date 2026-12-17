// Provider health model (2026-12-17 master prompt): service health is
// separate from data coverage. HTTP 200 + valid JSON + zero businesses
// is a HEALTHY service with EMPTY_RESULT coverage — never a failure,
// and never a fake green either. Every diagnostic carries the fields
// below; secrets and full provider responses are never included.

export type HealthStatus =
  | "HEALTHY" | "DEGRADED" | "EMPTY_RESULT" | "CONFIGURED_UNVERIFIED"
  | "UNCONFIGURED" | "RATE_LIMITED" | "UNAVAILABLE"
  | "AUTHENTICATION_FAILED" | "MODEL_UNAVAILABLE" | "INVALID_RESPONSE"
  | "FAILING" | "DISABLED";

export interface HealthCheck {
  provider: string;
  endpoint: string; // name/host only, never a URL with credentials
  checkType: string;
  status: HealthStatus;
  httpStatus: number | null;
  latencyMs: number;
  schemaOk: boolean | null;
  errorCategory: string | null;
  detail: string;
  recommendedAction: string;
  correlationId: string;
  checkedAt: string; // server-generated UTC ISO
  retryAfterMs: number | null;
}

let counter = 0;
export function correlationId(): string {
  counter = (counter + 1) % 1_000_000;
  return `lfg-${Date.now().toString(36)}-${counter.toString(36)}`;
}

export const DEGRADED_LATENCY_MS = 5000;

export function classifyHttp(input: {
  httpStatus: number | null;
  latencyMs: number;
  validJson?: boolean;
  elementCount?: number | null;
  networkError?: boolean;
}): { status: HealthStatus; errorCategory: string | null; recommendedAction: string } {
  const { httpStatus, latencyMs } = input;
  if (input.networkError || httpStatus === null)
    return { status: "UNAVAILABLE", errorCategory: "network", recommendedAction: "Endpoint unreachable — placed in cooldown; fallback endpoints serve meanwhile." };
  if (httpStatus === 401 || httpStatus === 403)
    return { status: "AUTHENTICATION_FAILED", errorCategory: "auth", recommendedAction: "Key rejected or access blocked — owner must check the credential in the hosting environment." };
  if (httpStatus === 404)
    return { status: "MODEL_UNAVAILABLE", errorCategory: "not_found", recommendedAction: "Configured model/resource not found at this API version — run model discovery." };
  if (httpStatus === 406)
    return { status: "FAILING", errorCategory: "not_acceptable_406", recommendedAction: "Server rejected the request format/IP (HTTP 406). Inspect response body; endpoint cooled down, fallback serves." };
  if (httpStatus === 429)
    return { status: "RATE_LIMITED", errorCategory: "rate_limit", recommendedAction: "Rate limited — back off and respect the provider cooldown." };
  if (httpStatus >= 500)
    return { status: "UNAVAILABLE", errorCategory: "provider_5xx", recommendedAction: "Provider-side error — retry later with backoff; fallback serves." };
  if (httpStatus < 200 || httpStatus >= 300)
    return { status: "FAILING", errorCategory: `http_${httpStatus}`, recommendedAction: "Unexpected HTTP status — inspect the safe error detail." };
  if (input.validJson === false)
    return { status: "INVALID_RESPONSE", errorCategory: "invalid_json", recommendedAction: "HTTP 200 but body is not the expected JSON schema — do not trust this response." };
  if (input.elementCount === 0)
    return { status: "EMPTY_RESULT", errorCategory: null, recommendedAction: "Service answered correctly; this query simply has no matching businesses (coverage, not health)." };
  if (latencyMs > DEGRADED_LATENCY_MS)
    return { status: "DEGRADED", errorCategory: "slow", recommendedAction: "Working but slow — latency budget and fallback legs cover it." };
  return { status: "HEALTHY", errorCategory: null, recommendedAction: "None." };
}

export function makeCheck(partial: Omit<HealthCheck, "correlationId" | "checkedAt"> & Partial<Pick<HealthCheck, "correlationId" | "checkedAt">>): HealthCheck {
  return {
    ...partial,
    correlationId: partial.correlationId ?? correlationId(),
    checkedAt: partial.checkedAt ?? new Date().toISOString(),
  };
}

/** Strip anything secret-shaped from a provider error snippet. */
export function safeSnippet(text: string, max = 160): string {
  return text
    .replace(/(api[_-]?key|token|secret|password|authorization)[^\s&"']*/gi, "$1=[redacted]")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
