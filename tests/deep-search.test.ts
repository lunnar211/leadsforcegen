// Deep-search regression tests (2026-12-17): the 200-300 lead
// request that returned ~10. Pure logic only — no live providers.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cappedDropSet, csePagePlan } from "../lib/engine/deepSearch.ts";
import { expansionCities, CITY_EXPANSION } from "../lib/engine/cities.ts";

describe("AI filter drop cap (non-destructive)", () => {
  it("small confident drops pass through", () => {
    assert.deepEqual([...cappedDropSet(40, [1, 5, 9])].sort((a, b) => a - b), [1, 5, 9]);
  });
  it("mass drop (>25%) fails open — nothing dropped", () => {
    const drop = Array.from({ length: 30 }, (_, i) => i); // 30 of 40
    assert.equal(cappedDropSet(40, drop).size, 0);
    assert.equal(cappedDropSet(300, Array.from({ length: 290 }, (_, i) => i)).size, 0);
  });
  it("invalid indices ignored", () => {
    assert.deepEqual([...cappedDropSet(10, [-1, 10, "x", 3])], [3]);
    assert.equal(cappedDropSet(10, null).size, 0);
  });
});

describe("CSE deep pagination plan", () => {
  it("small request = 1 call (quota care)", () => {
    assert.deepEqual(csePagePlan(10), { variants: 1, maxCalls: 1 });
  });
  it("deep request paginates across variants, capped at 10 calls", () => {
    assert.deepEqual(csePagePlan(300), { variants: 3, maxCalls: 10 });
    assert.deepEqual(csePagePlan(50), { variants: 3, maxCalls: 5 });
  });
});

describe("whole-country city expansion", () => {
  it("China deep request fans out to all seeded cities", () => {
    const cities = expansionCities("CN", 300);
    assert.equal(cities.length, CITY_EXPANSION.CN.length);
    assert.ok(cities.some((c) => c.name === "Shenzhen"));
    assert.ok(cities.some((c) => c.name === "Beijing"));
  });
  it("small request stays cheap, unknown country = no expansion", () => {
    assert.equal(expansionCities("CN", 10).length, 6);
    assert.deepEqual(expansionCities("XX", 300), []);
    assert.deepEqual(expansionCities(undefined, 300), []);
  });
});
