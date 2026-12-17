// Gemini Developer API model discovery (2026-12-17 master prompt).
// A valid key does NOT mean the configured model is valid (the live
// diagnostic showed key HTTP 200 but generation HTTP 404). So: list
// models from the backend, keep only generateContent-capable ones,
// select the configured model only if it exists, else an approved
// compatible fallback, else MODEL_UNAVAILABLE. Vertex AI is a
// separate integration and is never mixed with these endpoints.
// The key travels in the x-goog-api-key header only — never in URLs,
// logs, browser code, datasets or exports.

import { geminiModelChain } from "./modelFallback.ts";

export interface GeminiModelInfo { name: string; methods: string[] }

export function parseGeminiModels(data: unknown): GeminiModelInfo[] {
  const models = (data as { models?: unknown })?.models;
  if (!Array.isArray(models)) return [];
  const out: GeminiModelInfo[] = [];
  for (const m of models) {
    const name = String((m as { name?: unknown })?.name ?? "").replace(/^models\//, "");
    const methods = (m as { supportedGenerationMethods?: unknown })?.supportedGenerationMethods;
    if (name) out.push({ name, methods: Array.isArray(methods) ? methods.map(String) : [] });
  }
  return out;
}

/** Approved fallback preference: current flash-class models first,
 *  never preview/experimental/embedding/image-only variants. */
export function pickGeminiModel(available: GeminiModelInfo[], configured?: string): string | null {
  const usable = available.filter((m) => m.methods.includes("generateContent")).map((m) => m.name);
  if (!usable.length) return null;
  const want = (configured || "").trim();
  if (want && usable.includes(want)) return want;
  for (const preferred of geminiModelChain(undefined)) if (usable.includes(preferred)) return preferred;
  const flash = usable
    .filter((n) => /^gemini-[\d.]+-flash(-lite)?$/.test(n))
    .sort().reverse();
  return flash[0] ?? usable.find((n) => n.startsWith("gemini-")) ?? null;
}

let cache: { at: number; models: GeminiModelInfo[]; httpStatus: number } | null = null;
export function resetGeminiDiscoveryCache(): void { cache = null; }

export async function discoverGeminiModels(
  apiKey: string,
  timeoutMs = 4000,
): Promise<{ models: GeminiModelInfo[]; httpStatus: number; fromCache: boolean }> {
  if (cache && Date.now() - cache.at < 3600_000) return { models: cache.models, httpStatus: cache.httpStatus, fromCache: true };
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", {
    headers: { "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = res.ok ? await res.json().catch(() => null) : null;
  const models = parseGeminiModels(data);
  if (res.ok) cache = { at: Date.now(), models, httpStatus: res.status };
  return { models, httpStatus: res.status, fromCache: false };
}

/** Ordered models to actually call: discovered selection first, then
 *  the static chain (deduped). Discovery failure never blocks the
 *  chain — it only means selection is unverified. */
export async function geminiCallChain(apiKey: string, timeoutMs = 4000): Promise<{ chain: string[]; discovered: string | null; discoveryHttp: number | null }> {
  try {
    const { models, httpStatus } = await discoverGeminiModels(apiKey, timeoutMs);
    const picked = pickGeminiModel(models, process.env.GEMINI_MODEL);
    const chain = [...new Set([picked ?? "", ...geminiModelChain(process.env.GEMINI_MODEL)].filter(Boolean))];
    return { chain, discovered: picked, discoveryHttp: httpStatus };
  } catch {
    return { chain: geminiModelChain(process.env.GEMINI_MODEL), discovered: null, discoveryHttp: null };
  }
}
