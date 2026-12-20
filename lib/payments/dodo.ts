import { createHmac, timingSafeEqual } from "node:crypto";

// Dodo Payments (merchant of record, Nepal accepted) — env-gated Pro
// checkout. NOT free: no monthly fee, per-sale fees apply. Price lives
// in the Dodo product (owner creates a $19/mo Pro product); the server
// never trusts client amounts and the webhook only activates Pro when
// the verified paid amount covers $19 USD for OUR product id.
// Env (Vercel, owner pastes): DODO_PAYMENTS_API_KEY,
// DODO_PAYMENTS_WEBHOOK_KEY, DODO_PRODUCT_PRO. Checkout stays closed
// unless all three exist, so nobody pays into an unactivatable flow.
export const DODO_PRO_PRICE_MINOR = 1900; // $19.00
const env = (n: string) => process.env[n]?.trim() ?? "";

export function dodoConfigured(): boolean {
  return Boolean(env("DODO_PAYMENTS_API_KEY") && env("DODO_PAYMENTS_WEBHOOK_KEY") && env("DODO_PRODUCT_PRO"));
}
export function dodoBaseUrl(): string {
  const o = env("DODO_PAYMENTS_BASE_URL").replace(/\/+$/, "");
  if (/^https:\/\/(test|live)\.dodopayments\.com$/.test(o)) return o;
  return env("DODO_PAYMENTS_API_KEY").startsWith("dodo_test_")
    ? "https://test.dodopayments.com" : "https://live.dodopayments.com";
}
export async function createDodoCheckout(opts: { email: string; userId: string; origin: string }) {
  const res = await fetch(`${dodoBaseUrl()}/checkouts`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("DODO_PAYMENTS_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      product_cart: [{ product_id: env("DODO_PRODUCT_PRO"), quantity: 1 }],
      customer: { email: opts.email },
      return_url: `${opts.origin}/checkout?dodo_return=1`,
      metadata: { app: "leadsforcegen", plan: "pro", user_id: opts.userId, user_email: opts.email },
    }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  const j = res ? await res.json().catch(() => null) as Record<string, unknown> | null : null;
  const url = typeof j?.checkout_url === "string" ? j.checkout_url : "";
  if (!res?.ok || !/^https:\/\//.test(url)) return { ok: false as const, error: "Could not start Dodo checkout. Please try again shortly." };
  return { ok: true as const, checkoutUrl: url, sessionId: String(j?.session_id ?? j?.id ?? "") };
}

// Standard Webhooks scheme: HMAC-SHA256 over `${id}.${timestamp}.${raw}`
// with base64-decoded whsec_ secret; header holds `v1,<base64>` entries.
export function verifyDodoWebhook(rawBody: string, headers: Headers, nowMs = Date.now()): boolean {
  const secret = env("DODO_PAYMENTS_WEBHOOK_KEY");
  const id = headers.get("webhook-id") ?? "", ts = headers.get("webhook-timestamp") ?? "", sig = headers.get("webhook-signature") ?? "";
  if (!secret || !id || !ts || !sig) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > 300) return false;
  let key: Buffer;
  try { key = Buffer.from(secret.replace(/^whsec_/, ""), "base64"); if (key.length < 16) key = Buffer.from(secret, "utf8"); }
  catch { return false; }
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest();
  for (const part of sig.split(" ")) {
    const [v, val] = part.split(",");
    if (v !== "v1" || !val) continue;
    const given = Buffer.from(val, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

export interface DodoEvent { type: string; paymentId: string; userId: string; email: string; productOk: boolean; amountMinor: number; currency: string }
export function parseDodoEvent(raw: unknown): DodoEvent | null {
  const root = raw as Record<string, unknown> | null;
  if (!root || typeof root.type !== "string") return null;
  const data = (root.data ?? {}) as Record<string, unknown>;
  const md = (data.metadata ?? {}) as Record<string, unknown>;
  const customer = (data.customer ?? {}) as Record<string, unknown>;
  const cart = Array.isArray(data.product_cart) ? data.product_cart as Array<Record<string, unknown>> : [];
  const pid = String(cart[0]?.product_id ?? "");
  const expected = env("DODO_PRODUCT_PRO");
  // Fail closed: product must be present and be OUR Pro product, and
  // metadata must agree this is a LeadsForceGen Pro purchase.
  const productOk = Boolean(expected && pid && pid === expected && md.app === "leadsforcegen" && md.plan === "pro");
  const amountMinor = Math.round(Number(data.total_amount ?? data.amount ?? 0));
  return {
    type: root.type,
    paymentId: String(data.payment_id ?? data.id ?? ""),
    userId: String(md.user_id ?? ""),
    email: String(md.user_email ?? customer.email ?? "").trim().toLowerCase(),
    productOk,
    amountMinor: Number.isFinite(amountMinor) ? amountMinor : 0,
    currency: String(data.currency ?? "").toUpperCase(),
  };
}
export function dodoActivatesPro(ev: DodoEvent): boolean {
  return (ev.type === "payment.succeeded" || ev.type === "subscription.renewed")
    && ev.productOk && Boolean(ev.paymentId) && Boolean(ev.userId || ev.email)
    && ev.currency === "USD" && ev.amountMinor >= DODO_PRO_PRICE_MINOR;
}
