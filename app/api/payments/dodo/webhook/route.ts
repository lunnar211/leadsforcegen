import { NextResponse } from "next/server";
import { dodoActivatesPro, parseDodoEvent, verifyDodoWebhook } from "@/lib/payments/dodo";
import { alreadyProcessed, recordPayment, recordWebhookEvent } from "@/lib/payments/store";

// Dodo webhook: the ONLY path that activates Pro from Dodo.
// Signature-verified, deduped via webhook_events + UNIQUE payment id.
export async function POST(req: Request) {
  if (!process.env.DODO_PAYMENTS_WEBHOOK_KEY) return NextResponse.json({ error: "Dodo webhook not configured" }, { status: 503 });
  const raw = await req.text();
  if (!verifyDodoWebhook(raw, req.headers)) return NextResponse.json({ error: "Invalid Dodo signature" }, { status: 400 });
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  const ev = parseDodoEvent(parsed);
  if (!ev) return NextResponse.json({ error: "Bad event" }, { status: 400 });
  const eventId = req.headers.get("webhook-id") || "";
  if (!eventId) return NextResponse.json({ error: "Missing event id" }, { status: 400 });
  if (await recordWebhookEvent("dodo", eventId, ev.type)) return NextResponse.json({ ok: true, duplicate: true });
  if (dodoActivatesPro(ev)) {
    const paymentId = `dodo_${ev.paymentId}`;
    if (!(await alreadyProcessed("payment", "dodo", paymentId))) {
      await recordPayment({
        gateway: "dodo", gatewayPaymentId: paymentId, gatewayOrderId: ev.paymentId,
        userId: ev.userId || null, email: ev.email || null, plan: "pro",
        amount: ev.amountMinor, currency: ev.currency,
      });
    }
  }
  // Refund/cancel events are acknowledged only: downgrading here could
  // kill a plan legitimately kept alive by another gateway's payment.
  // Owner reviews refunds in the Dodo dashboard + admin money page.
  return NextResponse.json({ ok: true });
}
