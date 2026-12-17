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
  /** Per-endpoint attempt timeout; slow-but-working mirrors need
   *  more than the default or they can never answer in time. */
  timeoutMs?: number;
  note: string;
}

// Registry state verified live 2026-12-17 (sandbox + Vercel diag):
//  - overpass-api.de (+lz4/z): nginx HTTP 406 for every header/UA/
//    method variant from datacenter IPs — provider-side IP block,
//    not a request-format bug. DISABLED until a probe returns 200.
//  - kumi + private.coffee: HTTP 200 XHTML "runtime error: open64:
//    2 No such file or directory /opt/osm/db//osm3s_osm_base" —
//    their database socket is down. DISABLED until fixed upstream.
//  - nchc: timeouts. DISABLED.
//  - maps.mail.ru: the only working global mirror (~9s, occasional
//    504) — promoted to primary with a 15s attempt timeout (the old
//    7s cap made it unreachable in search) + one 504 retry.
// Disabled endpoints are reported as DISABLED in diagnostics (not
// failing) and are never called; OVERPASS_URL overrides the registry
// to re-enable an endpoint the moment it recovers.
export const OVERPASS_REGISTRY: OverpassEndpoint[] = [
  { id: "overpass-mail-ru", url: "https://maps.mail.ru/osm/tools/overpass/api/interpreter", priority: 1, enabled: true, emergencyOnly: false, timeoutMs: 15_000, note: "Primary (only working global mirror 2026-12-17). Slow ~9s = DEGRADED, occasional 504 retried once." },
  { id: "overpass-de", url: "https://overpass-api.de/api/interpreter", priority: 2, enabled: false, emergencyOnly: false, note: "DISABLED 2026-12-17: nginx HTTP 406 from datacenter IPs (all header/UA variants verified). Re-enable when a probe returns 200, or via OVERPASS_URL." },
  { id: "overpass-kumi", url: "https://overpass.kumi.systems/api/interpreter", priority: 3, enabled: false, emergencyOnly: false, note: "DISABLED 2026-12-17: provider DB down — HTTP 200 XHTML runtime error (osm3s_osm_base socket missing). Re-enable when upstream fixes it." },
  { id: "overpass-private-coffee", url: "https://overpass.private.coffee/api/interpreter", priority: 4, enabled: false, emergencyOnly: false, note: "DISABLED 2026-12-17: provider DB down — same osm3s_osm_base runtime error as kumi. Re-enable when upstream fixes it." },
  { id: "overpass-nchc", url: "https://overpass.nchc.org.tw/api/interpreter", priority: 5, enabled: false, emergencyOnly: false, note: "DISABLED: fetch failed/timeouts in diagnostics; re-enable only after connectivity is verified." },
];

/** Parse an Overpass response body. Broken mirrors answer HTTP 200
 *  with an XHTML error page ("runtime error: open64 … osm3s_osm_base")
 *  or JSON carrying a runtime-error remark — that is a provider
 *  outage (UNAVAILABLE), never EMPTY_RESULT and never a fake
 *  "0 elements". */
export function parseOverpassBody<T = unknown>(text: string): {
  elements: T[] | null;
  runtimeError: string | null;
  remark: string | null;
} {
  let data: { elements?: T[]; remark?: string } | null = null;
  try { data = JSON.parse(text) as { elements?: T[]; remark?: string }; } catch { /* XHTML error page */ }
  if (data && Array.isArray(data.elements)) {
    const remark = typeof data.remark === "string" ? data.remark : null;
    if (remark && /runtime error/i.test(remark) && data.elements.length === 0)
      return { elements: null, runtimeError: remark, remark };
    return { elements: data.elements, runtimeError: null, remark };
  }
  const m = text.match(/runtime error:[^<]*/i) || text.match(/<strong[^>]*>Error<\/strong>:?\s*([^<]*)/i);
  return { elements: null, runtimeError: m ? m[0].trim() : null, remark: null };
}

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
    // One retry on transient gateway errors (mail.ru 504s
    // intermittently, then answers) — same endpoint, short backoff,
    // only while budget remains. Never retry 406/429/auth.
    for (let retry = 0; retry <= 1; retry++) {
    const t0 = Date.now();
    try {
      const res = await fetch(ep.url, {
        method: "POST",
        headers: { "User-Agent": OVERPASS_UA, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({ data: ql }),
        signal: AbortSignal.timeout(Math.min(ep.timeoutMs ?? attemptTimeoutMs, totalBudgetMs - (Date.now() - started))),
      });
      const latencyMs = Date.now() - t0;
      const text = await res.text().catch(() => "");
      if (!res.ok) {
        // Inspect the actual body (406 especially) — never hide it
        // behind "unknown error"; snippet is secret-redacted.
        const body = safeSnippet(text);
        const c = classifyHttp({ httpStatus: res.status, latencyMs });
        const transient = [502, 503, 504].includes(res.status);
        if (transient && retry === 0 && totalBudgetMs - (Date.now() - started) > 4000) {
          attempts.push({ endpointId: ep.id, host, status: c.status, httpStatus: res.status, latencyMs, elementCount: null, detail: `HTTP ${res.status} — transient gateway error, retrying once after backoff.` });
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        record(ep.id, c.status, res.status === 406 ? 10 * 60_000 : res.status === 429 ? 2 * 60_000 : 0);
        attempts.push({ endpointId: ep.id, host, status: c.status, httpStatus: res.status, latencyMs, elementCount: null, detail: `HTTP ${res.status}${body ? ` — ${body}` : ""}. ${c.recommendedAction}` });
        break;
      }
      const parsed = parseOverpassBody<T>(text);
      if (parsed.runtimeError) {
        // HTTP 200 XHTML/remark runtime error = provider DB outage.
        record(ep.id, "UNAVAILABLE", 10 * 60_000);
        attempts.push({ endpointId: ep.id, host, status: "UNAVAILABLE", httpStatus: res.status, latencyMs, elementCount: null, detail: `HTTP 200 but provider runtime error — ${safeSnippet(parsed.runtimeError, 120)}. Endpoint cooled down; fallback serves.` });
        break;
      }
      const valid = parsed.elements !== null;
      const count = valid ? parsed.elements!.length : null;
      const c = classifyHttp({ httpStatus: res.status, latencyMs, validJson: valid, elementCount: count });
      record(ep.id, c.status);
      attempts.push({
        endpointId: ep.id, host, status: c.status, httpStatus: res.status, latencyMs, elementCount: count,
        detail: valid
          ? `HTTP 200, ${count} element(s)${parsed.remark ? `, remark: ${safeSnippet(parsed.remark, 80)}` : ""}. ${c.recommendedAction}`
          : `HTTP 200 but no elements array. ${c.recommendedAction}`,
      });
      if (valid && count! > 0) return { elements: parsed.elements!, attempts, servedBy: ep.id };
      break;
      // EMPTY_RESULT / INVALID_RESPONSE: coverage/schema signal, try
      // the next endpoint sequentially (replication lag differs).
    } catch (e) {
      const latencyMs = Date.now() - t0;
      const c = classifyHttp({ httpStatus: null, latencyMs, networkError: true });
      record(ep.id, c.status);
      attempts.push({ endpointId: ep.id, host, status: c.status, httpStatus: null, latencyMs, elementCount: null, detail: `${e instanceof Error ? safeSnippet(e.message, 100) : "network error"}. ${c.recommendedAction}` });
      break;
    }
    }
  }
  return { elements: [], attempts, servedBy: null };
}
