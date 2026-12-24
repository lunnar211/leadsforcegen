import { NextResponse } from "next/server";
import { requireAdminMutation, requireAdminSession, serviceClient } from "@/lib/adminDb";
import { isFakeAccount } from "@/lib/adminStats";

// Owner-only support inbox: list tickets, set status, save a reply.
// The reply is stored on the ticket and shown to the user in their
// dashboard support card the next time they load it.
export async function GET() {
  if (!(await requireAdminSession())) return NextResponse.json({ ok: false, error: "Admin session required." }, { status: 403 });
  const admin = serviceClient();
  if (!admin) return NextResponse.json({ ok: false, error: "Supabase is not configured." }, { status: 503 });
  const { data, error } = await admin.from("support_tickets").select("id, email, subject, message, status, admin_reply, created_at").order("created_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ ok: true, data: { tickets: [], activated: false } });
  // Auto-close open tickets from fake/reserved domains (testmail
  // probes incl. XSS-title tests) — never real users.
  const rows = data || [];
  const fakeOpen = rows.filter((t) => t.status === "open" && isFakeAccount(t.email as string));
  if (fakeOpen.length) {
    await admin.from("support_tickets").update({ status: "closed", updated_at: new Date().toISOString() })
      .in("id", fakeOpen.map((t) => t.id));
    for (const t of fakeOpen) t.status = "closed";
  }
  return NextResponse.json({ ok: true, data: { tickets: rows, activated: true, autoClosedFake: fakeOpen.length } });
}

export async function POST(req: Request) {
  if (!(await requireAdminMutation(req))) return NextResponse.json({ ok: false, error: "Admin session required." }, { status: 403 });
  const admin = serviceClient();
  if (!admin) return NextResponse.json({ ok: false, error: "Supabase is not configured." }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { id?: string; status?: string; admin_reply?: string };
  if (!body.id) return NextResponse.json({ ok: false, error: "Missing ticket id." }, { status: 400 });
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.status && ["open", "answered", "closed"].includes(body.status)) patch.status = body.status;
  if (typeof body.admin_reply === "string") {
    patch.admin_reply = body.admin_reply.slice(0, 4000);
    if (body.admin_reply.trim() && !body.status) patch.status = "answered";
  }
  const { error } = await admin.from("support_tickets").update(patch).eq("id", body.id);
  if (error) return NextResponse.json({ ok: false, error: "Could not update the ticket." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
