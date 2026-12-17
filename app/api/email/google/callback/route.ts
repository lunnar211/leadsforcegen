import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/quota";
import { decryptSecret, encryptSecret } from "@/lib/email/crypto";
import { exchangeGoogleCode, GOOGLE_CONTACTS_SCOPE } from "@/lib/email/gmail";

// Google OAuth callback. The encrypted state binds the connection to
// the signed-in Pro user who started it (10-minute expiry). The
// refresh token is stored ONLY in the encrypted settings blob.
// Stored provider is "smtp" (DB CHECK constraint) + {google:true}
// marker — same pattern as the platform sender.
export async function GET(req: Request) {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "https://leadsforcegen.vercel.app").replace(/\/$/, "");
  const back = (q: string) => NextResponse.redirect(`${base}/bulk-email?google=${q}`);
  const url = new URL(req.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  if (!code || !state) return back("error");
  let userId = "";
  let wantContacts = false;
  try {
    const parsed = JSON.parse(decryptSecret(state)) as { userId?: string; exp?: number; contacts?: boolean };
    if (!parsed.userId || !parsed.exp || parsed.exp < Date.now()) return back("expired");
    userId = parsed.userId;
    wantContacts = parsed.contacts === true;
  } catch {
    return back("error");
  }
  try {
    const { refreshToken, email, scopes } = await exchangeGoogleCode(code);
    const admin = serviceClient();
    if (!admin) return back("error");
    // Preserve an existing postal address / sender name if present.
    const { data: existing } = await admin
      .from("email_settings")
      .select("sender_name, key_enc")
      .eq("user_id", userId)
      .maybeSingle();
    let postalAddress = "";
    try {
      const old = JSON.parse(decryptSecret(existing?.key_enc as string)) as Record<string, unknown>;
      if (typeof old.postalAddress === "string") postalAddress = old.postalAddress;
    } catch { /* first connect */ }
    const blob = {
      google: true,
      refreshToken,
      email,
      contacts: wantContacts && scopes.includes(GOOGLE_CONTACTS_SCOPE),
      postalAddress,
    };
    const { error } = await admin.from("email_settings").upsert({
      user_id: userId,
      provider: "smtp",
      key_enc: encryptSecret(JSON.stringify(blob)),
      sender_name: (existing?.sender_name as string) || "",
      sender_email: email,
      webhook_url: null,
      updated_at: new Date().toISOString(),
    });
    if (error) return back("error");
    return back("connected");
  } catch {
    return back("error");
  }
}
