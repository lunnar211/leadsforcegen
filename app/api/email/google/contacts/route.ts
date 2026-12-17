import { NextResponse } from "next/server";
import { requireProUser, loadSettings, settingsBlob } from "@/lib/email/guard";
import { fetchGoogleContactEmails } from "@/lib/email/gmail";
import { rateLimit } from "@/lib/rate-limit";

// Import the connected user's OWN Google Contacts (explicit consent
// scope only). Returns emails to the panel, where they flow through
// the same verify/suppression pipeline as an uploaded list.
export async function POST(req: Request) {
  const auth = await requireProUser(req);
  if ("status" in auth) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  if (!(await rateLimit(`google-contacts:${auth.user.id}`, 10, 3600_000))) {
    return NextResponse.json({ ok: false, error: "Too many contact imports — try again later." }, { status: 429 });
  }
  const settings = await loadSettings(auth.user.id);
  const blob = settings ? settingsBlob(settings) : {};
  if (blob.google !== true || typeof blob.refreshToken !== "string") {
    return NextResponse.json({ ok: false, error: "Connect your Google account first." }, { status: 400 });
  }
  if (blob.contacts !== true) {
    return NextResponse.json({ ok: false, error: "Contacts access was not granted — reconnect Google with the contacts option ticked." }, { status: 400 });
  }
  try {
    const emails = await fetchGoogleContactEmails(blob.refreshToken);
    return NextResponse.json({ ok: true, data: { emails, count: emails.length } });
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 300) : "Contacts import failed";
    return NextResponse.json({ ok: false, error: msg }, { status: 502 });
  }
}
