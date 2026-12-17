import { NextResponse } from "next/server";
import { requireProUser } from "@/lib/email/guard";
import { encryptSecret } from "@/lib/email/crypto";
import { googleAuthUrl, googleOAuthConfigured } from "@/lib/email/gmail";

// "Connect Google account" start: authenticated fetch returns the
// Google consent URL; the browser then navigates there. State is an
// AES-256-GCM encrypted {userId, exp, contacts} blob — the callback
// trusts only that, never a client-supplied user id.
export async function POST(req: Request) {
  const auth = await requireProUser(req);
  if ("status" in auth) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  if (!googleOAuthConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Google connect is not set up on the server yet — the site owner must add the Google OAuth keys in Vercel (steps are shown in Bulk Email). Brevo/platform/SMTP still work." },
      { status: 502 },
    );
  }
  const body = await req.json().catch(() => ({}));
  const contacts = body.contacts === true;
  let state: string;
  try {
    state = encryptSecret(JSON.stringify({ userId: auth.user.id, exp: Date.now() + 10 * 60_000, contacts }));
  } catch {
    return NextResponse.json({ ok: false, error: "Email credentials cannot be stored yet — the server secret is not configured." }, { status: 502 });
  }
  return NextResponse.json({ ok: true, data: { url: googleAuthUrl(state, contacts) } });
}
