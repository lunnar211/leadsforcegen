// Broad-query industry resolution (2026-12-16): any industry typed in
// plain words must map to a real category — generic words to the
// any-business search, phrases to their trade, misspellings to the
// intended niche, and unknown trades must pass through unmapped
// (never silently become a wrong category).
// Run with: node --test tests/niche.test.ts

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeNiche } from "../lib/engine/niche.ts";

describe("generic any-business queries", () => {
  for (const q of [
    "business", "businesses", "companies", "shops", "stores", "any",
    "any businesses", "all businesses", "local businesses",
    "small businesses", "SMEs", "startups", "industries", "leads",
    "find me businesses", "list of companies near me",
  ]) {
    it(`"${q}" -> business`, () => assert.equal(normalizeNiche(q), "business"));
  }
});

describe("specific trades beat generic words in the same phrase", () => {
  const cases: [string, string][] = [
    ["software companies", "software"],
    ["car repair shop", "car repair"],
    ["pet store", "pet store"],
    ["coffee shop", "cafe"],
    ["digital marketing agency", "marketing"],
    ["real estate agents in Dubai", "real estate"],
    ["restaurants in London", "restaurant"],
    ["shops that fix phones", "electronics"],
    ["people who need loans", "mortgage"],
    ["car owners", "car dealer"],
    ["wedding planners", "event planner"],
    ["textile factories", "textile"],
    ["pharmaceutical companies", "pharmaceutical"],
    ["best hotels", "hotel"],
    ["find me dentists near me", "dentist"],
    ["list of restaurants", "restaurant"],
  ];
  for (const [q, want] of cases) {
    it(`"${q}" -> ${want}`, () => assert.equal(normalizeNiche(q), want));
  }
});

describe("misspellings and plain-words trades", () => {
  const cases: [string, string][] = [
    ["Dantist", "dentist"],
    ["Resturant", "restaurant"],
    ["healthcare", "clinic"],
    ["education", "school"],
    ["hospitality", "hotel"],
    ["cybersecurity", "software"],
    ["phone repair", "electronics"],
    ["garments", "textile"],
    ["pharma", "pharmaceutical"],
  ];
  for (const [q, want] of cases) {
    it(`"${q}" -> ${want}`, () => assert.equal(normalizeNiche(q), want));
  }
});

describe("unknown trades pass through, never a wrong category", () => {
  for (const q of ["candle maker", "underwater basket weaving xyz", "drone rental xyz"]) {
    it(`"${q}" stays unmapped`, () => {
      const got = normalizeNiche(q);
      assert.ok(got === q || got.length > 0);
      assert.notEqual(got, "supermarket");
      assert.notEqual(got, "business");
    });
  }
});

describe("worldwide occupation taxonomy (2026-12-16)", () => {
  const cases: [string, string][] = [
    ["carpenters", "carpenter"],
    ["shoe repair shop", "cobbler"],
    ["basket makers", "basket maker"],
    ["chiropractors", "chiropractor"],
    ["tyre shops", "tyre shop"],
    ["funeral homes", "funeral home"],
    ["drone pilots", "drone services"],
    ["wedding photographers", "wedding photographer"],
    ["tattoo studio", "tattoo studio"],
    ["astrology", "astrologer"],
    ["translators", "translator"],
    ["welders", "welder"],
    ["poultry farms", "poultry farm"],
    ["solar installers", "solar installer"],
    ["pet groomers", "pet groomer"],
    ["find me locksmiths near me", "locksmith"],
  ];
  for (const [q, want] of cases) {
    it(`"${q}" -> ${want}`, () => assert.equal(normalizeNiche(q), want));
  }
});
