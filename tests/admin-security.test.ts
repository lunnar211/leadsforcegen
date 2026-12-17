// Admin CSRF guard, verified-email gate, AI model fallbacks and
// occupation-matching keys (2026-12-17 upgrade).
// Run with: node --test tests/admin-security.test.ts

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSameOriginRequest } from "../lib/adminAuth.ts";
import { emailGateReason } from "../lib/auth/emailGate.ts";
import { groqModelChain, geminiModelChain, isRetryableModelStatus } from "../lib/engine/modelFallback.ts";
import { BUSINESS_TAG_KEYS, candidateTagValues } from "../lib/engine/taxonomy.ts";

describe("admin CSRF origin guard", () => {
  const url = "https://leadsforcegen.vercel.app/api/admin/users";
  it("accepts same-origin Origin", () => {
    const req = new Request(url, { method: "POST", headers: { origin: "https://leadsforcegen.vercel.app" } });
    assert.equal(isSameOriginRequest(req), true);
  });
  it("rejects cross-origin Origin", () => {
    const req = new Request(url, { method: "POST", headers: { origin: "https://evil.example" } });
    assert.equal(isSameOriginRequest(req), false);
  });
  it("rejects subdomain Origin", () => {
    const req = new Request(url, { method: "POST", headers: { origin: "https://x.leadsforcegen.vercel.app" } });
    assert.equal(isSameOriginRequest(req), false);
  });
  it("falls back to Referer, rejects missing both", () => {
    const ok = new Request(url, { method: "POST", headers: { referer: "https://leadsforcegen.vercel.app/admin" } });
    assert.equal(isSameOriginRequest(ok), true);
    const none = new Request(url, { method: "POST" });
    assert.equal(isSameOriginRequest(none), false);
  });
});

describe("verified original email gate", () => {
  it("blocks disposable even when confirmed", () => {
    assert.equal(emailGateReason({ email: "a@tempmail.com", emailConfirmedAt: "2026-01-01", disposable: true }), "disposable");
  });
  it("blocks unconfirmed password accounts", () => {
    assert.equal(emailGateReason({ email: "a@gmail.com", emailConfirmedAt: null, provider: "email", disposable: false }), "unverified");
  });
  it("allows confirmed original email and Google", () => {
    assert.equal(emailGateReason({ email: "a@gmail.com", emailConfirmedAt: "2026-01-01", provider: "email", disposable: false }), "ok");
    assert.equal(emailGateReason({ email: "a@gmail.com", emailConfirmedAt: null, provider: "google", disposable: false }), "ok");
  });
});

describe("AI model fallback chains", () => {
  it("configured model first, known-good fallbacks after, deduped", () => {
    assert.deepEqual(groqModelChain("custom-model")[0], "custom-model");
    assert.ok(groqModelChain("").includes("llama-3.3-70b-versatile"));
    assert.equal(new Set(groqModelChain("openai/gpt-oss-20b")).size, groqModelChain("openai/gpt-oss-20b").length);
    assert.deepEqual(geminiModelChain(""), ["gemini-2.5-flash", "gemini-2.5-flash-lite"]);
  });
  it("retries only 404/429/5xx", () => {
    assert.equal(isRetryableModelStatus(404), true);
    assert.equal(isRetryableModelStatus(503), true);
    assert.equal(isRetryableModelStatus(401), false);
    assert.equal(isRetryableModelStatus(400), false);
  });
});

describe("occupation matching keys", () => {
  it("business tag keys cover building/landuse/power/aeroway trades", () => {
    for (const k of ["building", "landuse", "power", "aeroway"]) {
      assert.ok((BUSINESS_TAG_KEYS as readonly string[]).includes(k), k);
    }
  });
  it("unknown occupation derives matchable tag values", () => {
    const values = candidateTagValues("candle makers");
    assert.ok(values.includes("candle_maker") || values.includes("candle"));
  });
});
