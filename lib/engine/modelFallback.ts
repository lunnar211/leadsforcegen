// Model fallback chains (2026-12-17): a retired/renamed env model
// (Groq 404) or an overloaded model (Gemini 503) must not kill the
// provider leg — try the configured model first, then known-good
// fallbacks, on 404/429/5xx only.
export function groqModelChain(envModel?: string): string[] {
  return [...new Set([
    (envModel || "").trim(),
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
  ].filter(Boolean))];
}

export function geminiModelChain(envModel?: string): string[] {
  return [...new Set([
    (envModel || "").trim(),
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
  ].filter(Boolean))];
}

export function isRetryableModelStatus(status: number): boolean {
  return status === 404 || status === 429 || status >= 500;
}
