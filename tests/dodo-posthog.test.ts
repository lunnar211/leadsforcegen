import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
// Env must be set before importing the modules under test.
process.env.DODO_PAYMENTS_API_KEY = "dodo_test_x";
process.env.DODO_PAYMENTS_WEBHOOK_KEY = "whsec_" + Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
process.env.DODO_PRODUCT_PRO = "prod_pro";
const { dodoConfigured, dodoBaseUrl, verifyDodoWebhook, parseDodoEvent, dodoActivatesPro } = await import("../lib/payments/dodo.ts");
const { posthogConfig, pageviewPath, shouldTrack } = await import("../lib/posthog.ts");

describe("dodo config", () => {
  it("configured only with all three env vars; test key -> test host", () => {
    assert.equal(dodoConfigured(), true);
    assert.equal(dodoBaseUrl(), "https://test.dodopayments.com");
  });
});
describe("dodo webhook verify + activation gate", () => {
  const body = JSON.stringify({ type: "payment.succeeded", data: { payment_id: "pay_1", total_amount: 1900, currency: "USD",
    product_cart: [{ product_id: "prod_pro" }], metadata: { app: "leadsforcegen", plan: "pro", user_id: "u1", user_email: "a@b.c" } } });
  const ts = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from("0123456789abcdef0123456789abcdef");
  const sig = "v1," + createHmac("sha256", key).update(`evt_1.${ts}.${body}`).digest("base64");
  const headers = new Headers({ "webhook-id": "evt_1", "webhook-timestamp": ts, "webhook-signature": sig });
  it("valid signature passes, tampered fails", () => {
    assert.equal(verifyDodoWebhook(body, headers), true);
    assert.equal(verifyDodoWebhook(body + " ", headers), false);
  });
  it("activates only on paid, right product, >= $19 USD", () => {
    const ev = parseDodoEvent(JSON.parse(body))!;
    assert.equal(dodoActivatesPro(ev), true);
    assert.equal(dodoActivatesPro({ ...ev, amountMinor: 100 }), false);
    assert.equal(dodoActivatesPro({ ...ev, currency: "EUR" }), false);
    assert.equal(dodoActivatesPro({ ...ev, productOk: false }), false);
    assert.equal(dodoActivatesPro({ ...ev, type: "subscription.active" }), false);
  });
  it("wrong product in cart fails closed", () => {
    const bad = JSON.parse(body); bad.data.product_cart[0].product_id = "prod_other";
    assert.equal(parseDodoEvent(bad)!.productOk, false);
  });
});
describe("posthog privacy config", () => {
  it("off without key; https host only", () => {
    assert.equal(posthogConfig({}), null);
    assert.equal(posthogConfig({ NEXT_PUBLIC_POSTHOG_KEY: "k", NEXT_PUBLIC_POSTHOG_HOST: "http://x.com" }), null);
    assert.deepEqual(posthogConfig({ NEXT_PUBLIC_POSTHOG_KEY: "k" }), { key: "k", host: "https://us.i.posthog.com" });
  });
  it("strips query/hash; DNT and consent gate", () => {
    assert.equal(pageviewPath("/leads?email=a@b.c#x"), "/leads");
    assert.equal(shouldTrack({ consented: true, doNotTrack: "1" }), false);
    assert.equal(shouldTrack({ consented: false, doNotTrack: null }), false);
    assert.equal(shouldTrack({ consented: true, doNotTrack: null }), true);
  });
});
