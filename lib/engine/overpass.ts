// Overpass endpoint registry + sequential, circuit-broken querying
// (2026-12-17 master prompt). Rules enforced here:
//  - server-side only (callers are API routes / engine, never browser)
//  - POST form field `data`, Accept: application/json, descriptive UA
//  - NEVER race the same query to every mirror simultaneously:
//    endpoints are tried in priority order, one at a time, bounded by
//    a total time budget and a max attempt count
//  - zero elements = EMPTY_RESULT coverage, not a transport failure
//  - HTTP 406 body is inspected (safe snippet) and the endpoint is
//    cooled down; 429/5xx retry only via the next endpoint + backoff
//  - NCHC disabled until connectivity is verified; maps.mail.ru is
//    emergency-only (measured ~9s = DEGRADED)
//  - per-endpoint circuit breaker: 3 consecutive failures -> cooldown

import { classifyHttp, safeSnippet, type HealthStatus } from "./health.ts";

export interface OverpassEndpoint {
  id: string;
  url: string;
  priority: number;
  enabled: boolean;
  emergencyOnly: boolean;
  note: string;
}

export const OVERPASS_REGISTRY: OverpassEndpoint[] = [
  { id: "overpass-de", url: "https://overpass-api.de/api/interpreter", priority: 1, enabled: true, emergencyOnly: false, note: "Primary. Known to answer HTTP 406 to some datacenter IPs." },
  { id: "overpass-kumi", url: "https://overpass.kumi.systems/api/interpreter", priority: 2, enabled: true, emergencyOnly: false, note: "Full-planet mirror." },
  { id: "overpass-private-coffee", url: "https://overpass.private.coffee/api/interpreter", priority: 3, enabled: true, emergencyOnly: false, note: "Full-planet mirror." },
  { id: "overpass-nchc", url: "https://overpass.nchc.org.tw/api/interpreter", priority: 4, enabled: false, emergencyOnly: false, note: "DISABLED: fetch failed in diagnostics; re-enable only after connectivity is verified." },
  { id: "overpass-mail-ru", url: "https://maps.mail.ru/osm/tools/overpass/api/interpreter", priority: 5, enabled: true, emergencyOnly: true, note: "Emergency fallback only — measured ~9s (DEGRADED)." },
];

export const OVERPASS_UA = "LeadsForceGen/1.0 (https://leadsforcegen.vercel.app; contact via site)";

interface Breaker { failures: number; cooldownUntil: number; lastStatus: HealthStatus | null }
const breakers = new Map<string, Breaker>();
export function breakerState(id: string): Breaker {
  return breakers.get(id) ?? { failures: 0, cooldownUntil: 0, lastStatus: null };
}
export function resetBreakers(): void { breakers.clear(); }

function record(id: string, status: HealthStatus, cooldownMs = 0): void {
  const b = breakerState(id);
  if (status === "HEALTHY" || status === "EMPTY_RESULT" || status === "DEGRADED") {
    breakers.set(id, { failures: 0, cooldownUntil: 0, lastStatus: status });
    return;
  }
  const failures = b.failures + 1;
  const cool = cooldownMs || (failures >= 3 ? 5 * 60_000 : 0);
  breakers.set(id, { failures, cooldownUntil: Date.now() + cool, lastStatus: status });
}

export interface OverpassAttempt {
  endpointId: string;
  host: string;
  status: HealthStatus;
  httpStatus: number | null;
  latencyMs: number;
  elementCount: number | null;
  detail: string;
}

export interface OverpassResult<T> {
  elements: T[];
  attempts: OverpassAttempt[];
  servedBy: string | null;
}

/** Endpoints to try, in order. OVERPASS_URL env (comma list) overrides
 *  the registry — an explicitly listed endpoint counts as verified. */
export function overpassEndpoints(envUrl?: string): OverpassEndpoint[] {
  if (envUrl?.trim()) {
    return envUrl.split(",").map((s) => s.trim()).filter(Boolean).map((url, i) => ({
      id: `env-${i}`, url, priority: i + 1, enabled: true, emergencyOnly: false, note: "Configured via OVERPASS_URL.",
    }));
  }
  return [...OVERPASS_REGISTRY].sort((a, b) => a.priority - b.priority);
}

export async function queryOverpass<T = unknown>(
  ql: string,
  opts: { totalBudgetMs?: number; attemptTimeoutMs?: number; maxAttempts?: number; envUrl?: string } = {},
): Promise<OverpassResult<T>> {
  const totalBudgetMs = opts.totalBudgetMs ?? 14_000;
  const attemptTimeoutMs = opts.attemptTimeoutMs ?? 7_000;
  const maxAttempts = opts.maxAttempts ?? 4;
  const started = Date.now();
  const attempts: OverpassAttempt[] = [];
  let tried = 0;

  for (const ep of overpassEndpoints(opts.envUrl ?? process.env.OVERPASS_URL)) {
    if (tried >= maxAttempts) break;
    const remaining = totalBudgetMs - (Date.now() - started);
    if (remaining < 1200) break;
    const host = (() => { try { return new URL(ep.url).hostname; } catch { return ep.id; } })();
    if (!ep.enabled) {
      attempts.push({ endpointId: ep.id, host, status: "DISABLED", httpStatus: null, latencyMs: 0, elementCount: null, detail: ep.note });
      continue;
    }
    const b = breakerState(ep.id);
    if (b.cooldownUntil > Date.now()) {
      attempts.push({ endpointId: ep.id, host, status: "RATE_LIMITED", httpStatus: null, latencyMs: 0, elementCount: null, detail: `Circuit breaker cooldown (${b.failures} failures, last ${b.lastStatus ?? "?"}) — skipped, not hammered.` });
      continue;
    }
    tried++;
    const t0 = Date.now();
    try {
      const res = await fetch(ep.url, {
        method: "POST",
        headers: { "User-Agent": OVERPASS_UA, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({ data: ql }),
        signal: AbortSignal.timeout(Math.min(attemptTimeoutMs, remaining)),
      });
      const latencyMs = Date.now() - t0;
      if (!res.ok) {
        // Inspect the actual body (406 especially) — never hide it
        // behind "unknown error"; snippet is secret-redacted.
        const body = safeSnippet(await res.text().catch(() => ""));
        const c = classifyHttp({ httpStatus: res.status, latencyMs });
        record(ep.id, c.status, res.status === 406 ? 10 * 60_000 : res.status === 429 ? 2 * 60_000 : 0);
        attempts.push({ endpointId: ep.id, host, status: c.status, httpStatus: res.status, latencyMs, elementCount: null, detail: `HTTP ${res.status}${body ? ` — ${body}` : ""}. ${c.recommendedAction}` });
        continue;
      }
      const data = (await res.json().catch(() => null)) as { elements?: T[]; remark?: string } | null;
      const valid = Boolean(data && Array.isArray(data.elements));
      const count = valid ? data!.elements!.length : null;
      const c = classifyHttp({ httpStatus: res.status, latencyMs, validJson: valid, elementCount: count });
      record(ep.id, c.status);
      attempts.push({
        endpointId: ep.id, host, status: c.status, httpStatus: res.status, latencyMs, elementCount: count,
        detail: valid
          ? `HTTP 200, ${count} element(s)${data!.remark ? `, remark: ${safeSnippet(data!.remark, 80)}` : ""}. ${c.recommendedAction}`
          : `HTTP 200 but no elements array. ${c.recommendedAction}`,
      });
      if (valid && count! > 0) return { elements: data!.elements!, attempts, servedBy: ep.id };
      // EMPTY_RESULT / INVALID_RESPONSE: coverage/schema signal, try
      // the next endpoint sequentially (replication lag differs).
    } catch (e) {
      const latencyMs = Date.now() - t0;
      const c = classifyHttp({ httpStatus: null, latencyMs, networkError: true });
      record(ep.id, c.status);
      attempts.push({ endpointId: ep.id, host, status: c.status, httpStatus: null, latencyMs, elementCount: null, detail: `${e instanceof Error ? safeSnippet(e.message, 100) : "network error"}. ${c.recommendedAction}` });
    }
  }
  return { elements: [], attempts, servedBy: null };
}
