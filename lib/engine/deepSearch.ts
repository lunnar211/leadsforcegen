// Pure deep-search guards (2026-12-17), kept dependency-free so they
// are unit-testable without the Next.js module graph.

/** Non-destructive AI-filter guard: if the model asks to drop more
 *  than 25% of a batch, that is a filter malfunction — drop nothing
 *  (fail open). The filter is quality/scoring only; it must never
 *  mass-delete a deep result set (300 -> 10). */
export function cappedDropSet(batchLength: number, drop: unknown): Set<number> {
  const set = new Set(
    (Array.isArray(drop) ? drop : []).filter(
      (n): n is number => typeof n === "number" && n >= 0 && n < batchLength,
    ),
  );
  if (set.size > Math.floor(batchLength * 0.25)) return new Set();
  return set;
}

/** CSE deep-pagination plan: one call returns at most 10 results,
 *  which silently capped deep searches at ~10 when maps/DB were
 *  thin. Deep requests paginate across query variants, bounded to
 *  10 calls (=100 candidates) so one search cannot burn the
 *  100/day free quota; small requests stay a single call. */
export function csePagePlan(limit: number): { variants: number; maxCalls: number } {
  if (limit <= 10) return { variants: 1, maxCalls: 1 };
  return { variants: 3, maxCalls: Math.min(10, Math.ceil(limit / 10)) };
}
