// Worldwide occupation taxonomy + free-text OSM fallback (2026-12-16):
// any occupation in the world must be searchable — curated taxonomy
// first, derived tag-value/name clauses for everything else.
// Run with: node --test tests/taxonomy.test.ts

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  TAXONOMY,
  TAXONOMY_ALIASES,
  BUSINESS_TAG_KEYS,
  candidateTagValues,
  freeTextOsmClauses,
  osmClausesForNiche,
  sanitizePhrase,
  taxonomyTags,
} from "../lib/engine/taxonomy.ts";

describe("taxonomy size and integrity", () => {
  it("has 300+ occupations/industries", () => {
    assert.ok(TAXONOMY.length >= 300, `only ${TAXONOMY.length}`);
  });
  it("canonical names are unique", () => {
    const names = TAXONOMY.map((t) => t.name);
    assert.equal(new Set(names).size, names.length);
  });
  it("every entry has OSM tags with sane key:value shape", () => {
    for (const t of TAXONOMY) {
      assert.ok(t.tags.length >= 1, `${t.name} has no tags`);
      for (const [k, v] of t.tags) {
        assert.match(k, /^[a-z_]+$/, `${t.name} bad key ${k}`);
        assert.match(v, /^[a-z0-9_-]+$/, `${t.name} bad value ${v}`);
      }
      assert.ok(t.categories.length >= 1, `${t.name} has no DB categories`);
      assert.ok(t.terms.length >= 1, `${t.name} has no terms`);
    }
  });
  it("alias vocabulary is large (plain words users type)", () => {
    assert.ok(Object.keys(TAXONOMY_ALIASES).length >= 1000);
  });
  it("sample occupations resolve to precise tags", () => {
    assert.deepEqual(taxonomyTags("carpenter"), [["craft", "carpenter"]]);
    assert.ok(taxonomyTags("funeral home").some(([k, v]) => k === "shop" && v === "funeral_directors"));
    assert.ok(taxonomyTags("tyre shop").some(([k, v]) => k === "shop" && v === "tyres"));
    assert.ok(taxonomyTags("translator").some(([k, v]) => k === "office" && v === "translator"));
  });
});

describe("free-text fallback for unknown occupations", () => {
  it("derives candidate tag values from the phrase", () => {
    assert.deepEqual(candidateTagValues("basket makers"), ["basket_maker", "maker", "basket"]);
    const v = candidateTagValues("underwater basket weaving");
    assert.ok(v.includes("underwater_basket_weaving"));
    assert.ok(v.includes("basket_weaving"));
  });
  it("builds value-regex clauses across every business key + name clauses", () => {
    const clauses = freeTextOsmClauses("candle maker", {
      kind: "around", meters: 20000, lat: 27.7, lon: 85.3,
    });
    for (const k of BUSINESS_TAG_KEYS) {
      assert.ok(clauses.some((c) => c.startsWith(`nwr["${k}"~`)), `missing ${k} clause`);
    }
    assert.ok(clauses.some((c) => c.includes('"name"~"candle maker|candle|maker"')));
    assert.ok(clauses.some((c) => c.includes('"operator"~')));
    // Name regex radius is capped smaller than tag radius (dense cities).
    assert.ok(clauses.filter((c) => c.includes('"name"~')).every((c) => c.includes("around:10000")));
  });
  it("whole-country area clauses work for unknown occupations", () => {
    const clauses = freeTextOsmClauses("candle maker", { kind: "area" });
    assert.ok(clauses.length > 0);
    assert.ok(clauses.every((c) => c.includes("(area.a)")));
  });
  it("sanitizes QL injection out of user text", () => {
    const clauses = freeTextOsmClauses('x"]; out; evil["name', {
      kind: "around", meters: 20000, lat: 1, lon: 2,
    });
    const joined = clauses.join("");
    assert.ok(!joined.includes('"];'));
    assert.ok(!joined.includes("evil["));
    assert.equal(sanitizePhrase('a"b;c[d]'), "a b c d");
  });
  it("known niche uses precise tags; unknown uses free text", () => {
    const known = osmClausesForNiche("carpenter", taxonomyTags("carpenter"), ["carpenter"], {
      kind: "around", meters: 20000, lat: 27.7, lon: 85.3,
    });
    assert.ok(known.some((c) => c.includes('nwr["craft"="carpenter"](around:20000')));
    assert.ok(known.some((c) => c.includes('"name"~"carpenter"') && c.includes("around:5000")));
    const unknown = osmClausesForNiche("candle maker", [], ["candle maker"], { kind: "area" });
    assert.ok(unknown.some((c) => c.includes('"craft"~"^(candle_maker|maker|candle)$"')));
  });
});
