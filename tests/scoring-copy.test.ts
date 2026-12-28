import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { leadScore } from "../lib/engine/scoring.ts";
import { SEO_CITIES } from "../lib/seo-pages.ts";

const FULL = {
  address: true, phone: true, email: true, website: true,
  emailDomainMatch: true, structured: true, socials: true,
  confidence: 1, precise: true, distKm: 0.5, hours: true,
  emailMxVerified: true,
};

test("score reaches 100 only with every signal incl. email", () => {
  assert.equal(leadScore(FULL), 100);
  assert.equal(leadScore({ ...FULL, email: false }), 70);
  assert.equal(leadScore({ ...FULL, phone: false }), 80);
  assert.equal(leadScore({}), 5);
  assert.ok(leadScore({ address: true, phone: true, website: true }) < 70);
});

test("live-city copy derives from data, no stale six/1.1M claims", () => {
  const live = SEO_CITIES.filter((c) => c.live);
  assert.equal(live.length, 6);
  for (const f of ["app/page.tsx", "app/faq/page.tsx", "app/dashboard/page.tsx"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /six cities|six live|1\.1M/i, f);
  }
  const dash = readFileSync(new URL("../app/dashboard/page.tsx", import.meta.url), "utf8");
  for (const c of live) assert.ok(dash.includes(c.name), `dashboard lists ${c.name}`);
  const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.ok(home.includes("liveCities.length"));
  assert.ok(home.includes("measured metro-area dataset"));
});

test("sample/preview rows show phone AND email, caches busted (28 Dec)", () => {
  const lib = readFileSync(new URL("../lib/sampleLeads.ts", import.meta.url), "utf8");
  assert.ok(lib.includes("phone: p.phone"), "row carries published phone");
  assert.ok(lib.includes("email: p.email"), "row carries published email");
  assert.ok(lib.includes("getPreviewLeadsV3"), "preview cache identity bumped");
  assert.ok(lib.includes("getSampleLeadsV2"), "sample cache identity bumped");
  for (const f of ["components/SampleLeadTable.tsx", "app/leads/[city]/[niche]/page.tsx"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.ok(src.includes("r.phone"), `${f} renders phone`);
    assert.ok(src.includes("r.email"), `${f} renders email`);
  }
});
