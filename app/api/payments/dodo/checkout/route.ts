import { NextResponse } from "next/server";
import { getAuthUser, quotaConfigured } from "@/lib/quota";
import { createDodoCheckout, dodoConfigured } from "@/lib/payments/dodo";

// Dodo checkout: signed-in user only, server-side product/price.
// Pro activates ONLY from the signature-verified webhook.
export async function POST(req: Request) {
  if (!dodoConfigured()) return NextResponse.json({ ok: false, error: "Dodo checkout is not connected yet." }, { status: 503 });
  if (!quotaConfigured()) return NextResponse.json({ ok: false, error: "Accounts are not connected yet, so Pro cannot be activated automatically. Please check back shortly." }, { status: 503 });
  const user = await getAuthUser(req);
  if (!user) return NextResponse.json({ ok: false, error: "Sign in first, then try again." }, { status: 401 });
  if (!user.email) return NextResponse.json({ ok: false, error: "Your account has no email for checkout." }, { status: 400 });
  const origin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") || new URL(req.url).origin;
  const r = await createDodoCheckout({ email: user.email, userId: user.id, origin });
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 502 });
  return NextResponse.json({ ok: true, data: { url: r.checkoutUrl, sessionId: r.sessionId } });
}
