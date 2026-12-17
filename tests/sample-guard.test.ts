// Sample-table miscategorisation guard (2026-12-17 daily audit):
// a dental clinic must never appear in the Restaurants sample.
// Run with: node --test tests/sample-guard.test.ts

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dedupeByName, isPlausibleSampleRow } from "../lib/sampleGuard.ts";

describe("isPlausibleSampleRow", () => {
  it("drops a dental clinic from the restaurant sample by category", () => {
    assert.equal(
      isPlausibleSampleRow(
        { name: "Smile Care", category: "dental_clinic" },
        "restaurant",
      ),
      false,
    );
  });

  it("drops a dental clinic from the restaurant sample by name", () => {
    assert.equal(
      isPlausibleSampleRow(
        { name: "Kathmandu Dental Clinic", category: "restaurant" },
        "restaurant",
      ),
      false,
    );
  });

  it("keeps a real restaurant", () => {
    assert.equal(
      isPlausibleSampleRow(
        { name: "Thamel Kitchen House", category: "restaurant" },
        "restaurant",
      ),
      true,
    );
  });

  it("keeps a real dentist and drops a restaurant from dentists", () => {
    assert.equal(
      isPlausibleSampleRow(
        { name: "Oris Dental Centre", category: "dental_clinic" },
        "dentist",
      ),
      true,
    );
    assert.equal(
      isPlausibleSampleRow(
        { name: "Dubai Restaurant", category: "restaurant" },
        "dentist",
      ),
      false,
    );
  });

  it("does not filter niches without a guard rule", () => {
    assert.equal(
      isPlausibleSampleRow({ name: "Anything", category: "hotel" }, "plumber"),
      true,
    );
  });
});

describe("dedupeByName", () => {
  it("keeps the first row per business name", () => {
    const rows = dedupeByName([
      { name: "Dr Michael's Dental Clinic" },
      { name: "Oris Dental Centre" },
      { name: "dr michael's dental clinic" },
    ]);
    assert.equal(rows.length, 2);
  });
});
