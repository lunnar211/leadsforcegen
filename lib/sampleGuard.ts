// Guard for guest-visible sample/preview rows (2026-12-17 daily audit).
//
// Stored listings occasionally carry a wrong basic_category (a dental
// clinic surfaced in the Kathmandu "Restaurants" sample on 2026-12-16).
// The homepage sample is the product proof, so a row whose stored
// category is outside the requested niche family — or whose name
// plainly belongs to a different trade — is dropped from the sample
// rather than shown miscategorised. This only filters the fixed
// sample/preview tables; live search results are untouched.

const ALLOWED_CATEGORIES: Record<string, string[]> = {
  dentist: ["dental_clinic", "dentist"],
  restaurant: [
    "restaurant",
    "fast_food_restaurant",
    "casual_eatery",
    "food_truck_stand",
    "food_service",
  ],
};

// Name words that plainly contradict the requested niche.
const NAME_CONTRADICTIONS: Record<string, RegExp> = {
  restaurant:
    /\b(dental|dentist|clinic|hospital|pharmacy|school|college|salon|gym|hotel)\b/i,
  dentist: /\b(restaurant|cafe|café|kitchen|bakery|hotel|salon)\b/i,
};

export function isPlausibleSampleRow(
  row: { name: string; category: string | null },
  nicheCanonical: string,
): boolean {
  const allowed = ALLOWED_CATEGORIES[nicheCanonical];
  if (allowed && row.category && !allowed.includes(row.category)) {
    return false;
  }
  const contradiction = NAME_CONTRADICTIONS[nicheCanonical];
  if (contradiction && contradiction.test(row.name)) {
    return false;
  }
  return true;
}

/** Drop later rows with the same business name (stored listings can
 * hold duplicates with different phones — seen live 2026-12-17). */
export function dedupeByName<T extends { name: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const key = r.name.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
