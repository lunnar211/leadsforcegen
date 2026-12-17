import { cookies } from "next/headers";
import { connection } from "next/server";
import { ADMIN_COOKIE, verifyAdminSessionToken } from "@/lib/adminAuth";
import { serviceClient } from "@/lib/quota";
import { searchApisConfigured } from "@/lib/engine/cse";
import { groqModelChain, isRetryableModelStatus } from "@/lib/engine/modelFallback";
import { classifyHttp, makeCheck, safeSnippet, type HealthCheck } from "@/lib/engine/health";
import { OVERPASS_REGISTRY, OVERPASS_UA, breakerState, parseOverpassBody } from "@/lib/engine/overpass";
import { discoverGeminiModels, pickGeminiModel } from "@/lib/engine/gemini";
import { taxonomyCoverage } from "@/lib/engine/leadJobs";

// Owner-only pipeline diagnostics with the explicit health model
// (2026-12-17): HEALTHY / DEGRADED / EMPTY_RESULT /
// CONFIGURED_UNVERIFIED / UNCONFIGURED / RATE_LIMITED / UNAVAILABLE /
// AUTHENTICATION_FAILED / MODEL_UNAVAILABLE / INVALID_RESPONSE /
// FAILING / DISABLED. Service health is separate from coverage:
// 200 + 0 elements is EMPTY_RESULT, a configured-but-untested key is
// CONFIGURED_UNVERIFIED, an absent optional key is UNCONFIGURED.
// Overpass endpoints are probed SEQUENTIALLY, never raced.
export const maxDuration = 60;
const UA = OVERPASS_UA;

type Stage = HealthCheck & { stage: string; ok: boolean; ms: number };
function stage(c: HealthCheck): Stage {
  const ok = ["HEALTHY", "DEGRADED", "EMPTY_RESULT", "CONFIGURED_UNVERIFIED", "UNCONFIGURED", "DISABLED"].includes(c.status);
  return { ...c, stage: `${c.provider} (${c.endpoint})`, ok, ms: c.latencyMs };
}

export async function GET() {
  await connection();
  const store = await cookies();
  if (!verifyAdminSessionToken(store.get(ADMIN_COOKIE)?.value)) {
    return Response.json({ ok: false, error: "Owner sign-in required." }, { status: 403 });
  }
  const stages: Stage[] = [];
  const push = (c: HealthCheck) => stages.push(stage(c));

  // Nominatim geocode
  {
    const t0 = Date.now();
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent("Dubai")}`, {
        headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000),
      });
      const data = (await res.json().catch(() => null)) as unknown[] | null;
      const valid = Array.isArray(data);
      const c = classifyHttp({ httpStatus: res.status, latencyMs: Date.now() - t0, validJson: valid, elementCount: valid ? data.length : null });
      push(makeCheck({ provider: "geocode", endpoint: "nominatim.openstreetmap.org", checkType: "geocode", status: c.status, httpStatus: res.status, latencyMs: Date.now() - t0, schemaOk: valid, errorCategory: c.errorCategory, detail: `HTTP ${res.status}, ${valid ? data.length : 0} result(s)`, recommendedAction: c.recommendedAction, retryAfterMs: null }));
    } catch (e) {
      push(makeCheck({ provider: "geocode", endpoint: "nominatim.openstreetmap.org", checkType: "geocode", status: "UNAVAILABLE", httpStatus: null, latencyMs: Date.now() - t0, schemaOk: null, errorCategory: "network", detail: safeSnippet(e instanceof Error ? e.message : "network error"), recommendedAction: "Check outbound network / Nominatim status.", retryAfterMs: null }));
    }
  }

  // Overpass registry — sequential probes, disabled endpoints reported
  // as DISABLED without being called.
  const ql = `[out:json][timeout:20];(nwr["amenity"="dentist"](around:20000,25.2048,55.2708););out center 5;`;
  for (const ep of [...OVERPASS_REGISTRY].sort((a, b) => a.priority - b.priority)) {
    const host = new URL(ep.url).hostname;
    if (!ep.enabled) {
      push(makeCheck({ provider: "overpass", endpoint: host, checkType: "query", status: "DISABLED", httpStatus: null, latencyMs: 0, schemaOk: null, errorCategory: null, detail: ep.note, recommendedAction: "Known-broken upstream — not called. Re-enable via OVERPASS_URL once a probe returns 200.", retryAfterMs: null }));
      continue;
    }
    const t0 = Date.now();
    // One retry on transient gateway errors (mail.ru 504 then OK).
    for (let retry = 0; retry <= 1; retry++) {
    try {
      const res = await fetch(ep.url, {
        method: "POST",
        headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({ data: ql }),
        signal: AbortSignal.timeout((ep.timeoutMs ?? 8000) + 5000),
      });
      const latencyMs = Date.now() - t0;
      const text = await res.text().catch(() => "");
      if (!res.ok) {
        if ([502, 503, 504].includes(res.status) && retry === 0) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        const body = safeSnippet(text);
        const c = classifyHttp({ httpStatus: res.status, latencyMs });
        push(makeCheck({ provider: "overpass", endpoint: host, checkType: "query", status: c.status, httpStatus: res.status, latencyMs, schemaOk: null, errorCategory: c.errorCategory, detail: `HTTP ${res.status}${body ? ` — ${body}` : ""}${retry ? " (after 1 retry)" : ""}`, recommendedAction: c.recommendedAction, retryAfterMs: res.status === 406 ? 600_000 : res.status === 429 ? 120_000 : null }));
        break;
      }
      const parsed = parseOverpassBody(text);
      if (parsed.runtimeError) {
        push(makeCheck({ provider: "overpass", endpoint: host, checkType: "query", status: "UNAVAILABLE", httpStatus: res.status, latencyMs, schemaOk: false, errorCategory: "provider_runtime", detail: `HTTP 200 but provider runtime error — ${safeSnippet(parsed.runtimeError, 120)}`, recommendedAction: "Provider database outage — disable this endpoint in the registry until upstream fixes it; fallback serves.", retryAfterMs: 600_000 }));
        break;
      }
      const valid = parsed.elements !== null;
      const c = classifyHttp({ httpStatus: res.status, latencyMs, validJson: valid, elementCount: valid ? parsed.elements!.length : null });
      const b = breakerState(ep.id);
      push(makeCheck({ provider: "overpass", endpoint: host, checkType: "query", status: c.status, httpStatus: res.status, latencyMs, schemaOk: valid, errorCategory: c.errorCategory, detail: valid ? `HTTP 200, ${parsed.elements!.length} element(s)${retry ? " (after 1 retry)" : ""}${b.failures ? `, breaker failures ${b.failures}` : ""}` : "HTTP 200 but no elements array", recommendedAction: c.recommendedAction, retryAfterMs: null }));
      break;
    } catch (e) {
      push(makeCheck({ provider: "overpass", endpoint: host, checkType: "query", status: "UNAVAILABLE", httpStatus: null, latencyMs: Date.now() - t0, schemaOk: null, errorCategory: "network", detail: safeSnippet(e instanceof Error ? e.message : "network error"), recommendedAction: "Endpoint unreachable — cooldown + fallback.", retryAfterMs: null }));
      break;
    }
    }
  }

  // OSM API fallback (small bbox only — never a bulk map request)
  {
    const t0 = Date.now();
    try {
      const res = await fetch("https://api.openstreetmap.org/api/0.6/map.json?bbox=55.2658,25.1998,55.2758,25.2098", {
        headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(12000),
      });
      const latencyMs = Date.now() - t0;
      if (!res.ok) {
        const c = classifyHttp({ httpStatus: res.status, latencyMs });
        push(makeCheck({ provider: "osm-api-fallback", endpoint: "api.openstreetmap.org", checkType: "map.json", status: c.status, httpStatus: res.status, latencyMs, schemaOk: null, errorCategory: c.errorCategory, detail: `HTTP ${res.status}`, recommendedAction: c.recommendedAction, retryAfterMs: null }));
      } else {
        const data = (await res.json().catch(() => null)) as { elements?: unknown[] } | null;
        const valid = Boolean(data && Array.isArray(data.elements));
        const c = classifyHttp({ httpStatus: res.status, latencyMs, validJson: valid, elementCount: valid ? data!.elements!.length : null });
        push(makeCheck({ provider: "osm-api-fallback", endpoint: "api.openstreetmap.org", checkType: "map.json", status: c.status, httpStatus: res.status, latencyMs, schemaOk: valid, errorCategory: c.errorCategory, detail: `HTTP 200, ${valid ? data!.elements!.length : 0} element(s) in the small probe bbox`, recommendedAction: c.recommendedAction, retryAfterMs: null }));
      }
    } catch (e) {
      push(makeCheck({ provider: "osm-api-fallback", endpoint: "api.openstreetmap.org", checkType: "map.json", status: "UNAVAILABLE", httpStatus: null, latencyMs: Date.now() - t0, schemaOk: null, errorCategory: "network", detail: safeSnippet(e instanceof Error ? e.message : "network error"), recommendedAction: "Fallback unreachable.", retryAfterMs: null }));
    }
  }

  // Groq: key + real tiny generation (separate signals)
  if (!process.env.GROQ_API_KEY) {
    push(makeCheck({ provider: "groq", endpoint: "api.groq.com", checkType: "generate", status: "UNCONFIGURED", httpStatus: null, latencyMs: 0, schemaOk: null, errorCategory: null, detail: "GROQ_API_KEY not set", recommendedAction: "Owner sets the key in the hosting environment.", retryAfterMs: null }));
  } else {
    const t0 = Date.now();
    let last = 0; let done = false;
    for (const model of groqModelChain(process.env.AI_MODEL)) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: "user", content: "Say ok" }] }),
          signal: AbortSignal.timeout(10000),
        });
        last = res.status;
        if (res.ok) {
          push(makeCheck({ provider: "groq", endpoint: "api.groq.com", checkType: "generate", status: Date.now() - t0 > 5000 ? "DEGRADED" : "HEALTHY", httpStatus: 200, latencyMs: Date.now() - t0, schemaOk: true, errorCategory: null, detail: `Generation works (model ${model})`, recommendedAction: "None.", retryAfterMs: null }));
          done = true; break;
        }
        if (!isRetryableModelStatus(res.status)) break;
      } catch { last = 0; break; }
    }
    if (!done) {
      const c = classifyHttp({ httpStatus: last || null, latencyMs: Date.now() - t0, networkError: !last });
      push(makeCheck({ provider: "groq", endpoint: "api.groq.com", checkType: "generate", status: c.status, httpStatus: last || null, latencyMs: Date.now() - t0, schemaOk: null, errorCategory: c.errorCategory, detail: `Generation failed, last HTTP ${last || "network"}`, recommendedAction: c.recommendedAction, retryAfterMs: last === 429 ? 60_000 : null }));
    }
  }

  // Gemini: discovery -> selection -> real tiny generation. Healthy
  // only when auth + model exists + supports generateContent + a real
  // generation succeeds. A valid key alone is never "healthy".
  if (!process.env.GEMINI_API_KEY) {
    push(makeCheck({ provider: "gemini", endpoint: "generativelanguage.googleapis.com", checkType: "discover+generate", status: "UNCONFIGURED", httpStatus: null, latencyMs: 0, schemaOk: null, errorCategory: null, detail: "GEMINI_API_KEY not set", recommendedAction: "Owner sets the key in the hosting environment.", retryAfterMs: null }));
  } else {
    const t0 = Date.now();
    try {
      const { models, httpStatus } = await discoverGeminiModels(process.env.GEMINI_API_KEY, 8000);
      const picked = pickGeminiModel(models, process.env.GEMINI_MODEL);
      if (httpStatus !== 200) {
        const c = classifyHttp({ httpStatus, latencyMs: Date.now() - t0 });
        push(makeCheck({ provider: "gemini", endpoint: "generativelanguage.googleapis.com", checkType: "discover", status: c.status, httpStatus, latencyMs: Date.now() - t0, schemaOk: null, errorCategory: c.errorCategory, detail: `Model list HTTP ${httpStatus}`, recommendedAction: c.recommendedAction, retryAfterMs: null }));
      } else if (!picked) {
        push(makeCheck({ provider: "gemini", endpoint: "generativelanguage.googleapis.com", checkType: "discover", status: "MODEL_UNAVAILABLE", httpStatus, latencyMs: Date.now() - t0, schemaOk: true, errorCategory: "no_generate_content_model", detail: `Key valid, ${models.length} model(s) listed, none supports generateContent for the configured selection.`, recommendedAction: "MODEL_UNAVAILABLE: check GEMINI_MODEL / API version; Groq fallback serves.", retryAfterMs: null }));
      } else {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${picked}:generateContent`, {
          method: "POST",
          headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: "Say ok" }] }] }),
          signal: AbortSignal.timeout(10000),
        });
        const latencyMs = Date.now() - t0;
        if (res.ok) {
          push(makeCheck({ provider: "gemini", endpoint: "generativelanguage.googleapis.com", checkType: "discover+generate", status: latencyMs > 5000 ? "DEGRADED" : "HEALTHY", httpStatus: 200, latencyMs, schemaOk: true, errorCategory: null, detail: `Discovery OK (${models.length} models), selected ${picked}, generation works`, recommendedAction: "None.", retryAfterMs: null }));
        } else {
          const c = classifyHttp({ httpStatus: res.status, latencyMs });
          push(makeCheck({ provider: "gemini", endpoint: "generativelanguage.googleapis.com", checkType: "generate", status: res.status === 404 ? "MODEL_UNAVAILABLE" : c.status, httpStatus: res.status, latencyMs, schemaOk: null, errorCategory: c.errorCategory, detail: `Selected ${picked} but generation HTTP ${res.status}`, recommendedAction: res.status === 404 ? "MODEL_UNAVAILABLE: configured model not available at this API version — discovery required; Groq fallback serves." : c.recommendedAction, retryAfterMs: res.status === 429 ? 60_000 : null }));
        }
      }
    } catch (e) {
      push(makeCheck({ provider: "gemini", endpoint: "generativelanguage.googleapis.com", checkType: "discover+generate", status: "UNAVAILABLE", httpStatus: null, latencyMs: Date.now() - t0, schemaOk: null, errorCategory: "network", detail: safeSnippet(e instanceof Error ? e.message : "network error"), recommendedAction: "Groq fallback serves.", retryAfterMs: null }));
    }
  }

  // Search APIs: configured-but-untested is CONFIGURED_UNVERIFIED
  // (a live probe would burn daily quota), absent is UNCONFIGURED.
  const cfg = searchApisConfigured();
  push(makeCheck({ provider: "google-cse", endpoint: "customsearch.googleapis.com", checkType: "config", status: cfg.googleCse ? "CONFIGURED_UNVERIFIED" : "UNCONFIGURED", httpStatus: null, latencyMs: 0, schemaOk: null, errorCategory: null, detail: cfg.googleCse ? "GOOGLE_CSE_API_KEY + GOOGLE_CSE_CX set; not probed live (quota care) — leg activates when map/DB coverage is thin" : "GOOGLE_CSE_API_KEY + GOOGLE_CSE_CX not set — leg dark", recommendedAction: cfg.googleCse ? "None; first real search verifies it." : "Optional: owner sets both env vars.", retryAfterMs: null }));
  push(makeCheck({ provider: "brave-search", endpoint: "api.search.brave.com", checkType: "config", status: cfg.brave ? "CONFIGURED_UNVERIFIED" : "UNCONFIGURED", httpStatus: null, latencyMs: 0, schemaOk: null, errorCategory: null, detail: cfg.brave ? "BRAVE_SEARCH_API_KEY set; not probed live" : "BRAVE_SEARCH_API_KEY not set — optional leg dark, not a failure", recommendedAction: cfg.brave ? "None." : "Optional: owner sets BRAVE_SEARCH_API_KEY.", retryAfterMs: null }));

  // Supabase search_cache: small health query only
  {
    const t0 = Date.now();
    const sb = serviceClient();
    if (!sb) {
      push(makeCheck({ provider: "supabase", endpoint: "search_cache", checkType: "query", status: "UNCONFIGURED", httpStatus: null, latencyMs: 0, schemaOk: null, errorCategory: null, detail: "Service client not configured", recommendedAction: "Owner checks Supabase env vars.", retryAfterMs: null }));
    } else {
      const { error } = await sb.from("search_cache").select("cache_key").limit(1);
      const latencyMs = Date.now() - t0;
      push(makeCheck({ provider: "supabase", endpoint: "search_cache", checkType: "query", status: error ? "FAILING" : latencyMs > 5000 ? "DEGRADED" : "HEALTHY", httpStatus: null, latencyMs, schemaOk: !error, errorCategory: error ? "db" : null, detail: error ? safeSnippet(error.message, 120) : "Table reachable (small probe query)", recommendedAction: error ? "Check table/RLS/service key." : "None.", retryAfterMs: null }));
    }
  }

  const tax = taxonomyCoverage();
  return Response.json({
    ok: true,
    at: new Date().toISOString(),
    taxonomy: tax,
    attribution: "Map data © OpenStreetMap contributors, ODbL 1.0",
    stages,
  });
}
