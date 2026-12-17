import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/quota";
import { requireProUser, loadSettings, decryptCreds, settingsBlob } from "@/lib/email/guard";
import { decryptSecret, encryptSecret, hashToken } from "@/lib/email/crypto";
import { extractEmails } from "@/lib/email/extract";
import { buildHtml, rewriteLinks, sendOne, fireWebhook, attachmentAllowed, type Attachment, type ProviderCreds } from "@/lib/email/providers";
import { platformSender } from "@/lib/email/platform";
import { getBlocklist, isBlocked } from "@/lib/engine/blocklist";

// Caps that keep a campaign inside one serverless invocation and inside
// each free provider's own tier: a daily cap that follows the CONNECTED
// provider's free tier (Brevo 300, Resend 100, SMTP/Gmail 500), and a
// 50-second per-call deadline (the 60s serverless limit, not a license
// limit — the panel itself charges nothing per email). Every campaign
// stores its full supplied list, bounded by MAX_CAMPAIGN_RECIPIENTS
// (5000 bounds abuse without cutting real lists); each send call then
// sends only up to the remaining daily budget within its deadline, and
// anything unsent stays queued for the panel's one-click auto-continue,
// manual Resume, or the drain cron. The software never limits you
// beyond what your provider allows.
const MAX_CAMPAIGN_RECIPIENTS = 5000;
const DAILY_CAPS: Record<string, number> = { brevo: 300, resend: 100, smtp: 500, gmail: 500, platform: 300 };
const MAX_ATTACH_BYTES = 2 * 1024 * 1024;
const SEND_DEADLINE_MS = 50_000;

export async function POST(req: Request) {
  const t0 = Date.now();
  const auth = await requireProUser(req);
  if ("status" in auth) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  const admin = serviceClient();
  if (!admin) return NextResponse.json({ ok: false, error: "Email is not configured on the server." }, { status: 502 });

  const settings = await loadSettings(auth.user.id);
  if (!settings) {
    return NextResponse.json({ ok: false, error: "Connect a provider first (Bulk Email → Settings)." }, { status: 400 });
  }
  // Platform sender: the blob marker decides. Transport is Brevo with
  // the OWNER's env key, From is the owner's verified platform address
  // — never a user-supplied From. Reply-To comes from the saved blob
  // (user-supplied, validated at save time) or the platform address.
  let isPlatform = false;
  let platformReplyTo: string | null = null;
  try {
    const marker = JSON.parse(decryptSecret(settings.creds as string)) as Record<string, unknown>;
    if (marker.platform === true) {
      isPlatform = true;
      platformReplyTo = typeof marker.replyTo === "string" ? marker.replyTo : null;
    }
  } catch {
    // Not platform-marked (or unreadable): the parse below fails closed.
  }
  let creds: ProviderCreds;
  let fromName = settings.senderName;
  let fromEmail = settings.senderEmail;
  let replyTo: string | undefined;
  if (isPlatform) {
    const plat = platformSender();
    if (!plat) {
      return NextResponse.json({ ok: false, error: "Platform sender is not configured on the server." }, { status: 502 });
    }
    creds = { provider: "brevo", apiKey: plat.apiKey };
    fromEmail = plat.fromEmail;
    if (!fromName) fromName = "LeadsForceGen";
    replyTo = platformReplyTo || plat.fromEmail;
  } else {
    try {
      creds = decryptCreds(settings);
      if (creds.provider === "gmail") fromEmail = creds.email || fromEmail;
    } catch {
      return NextResponse.json({ ok: false, error: "Saved provider credentials could not be read. Re-save them in Settings." }, { status: 502 });
    }
  }

  // Postal footer (CAN-SPAM): every bulk mail carries the sender's
  // postal address. Platform mail uses the platform address env or
  // the user's saved address. Missing address = plain refusal, never
  // a footer-less send.
  const blob = settingsBlob(settings);
  const postalAddress = String(
    (isPlatform ? process.env.PLATFORM_POSTAL_ADDRESS || "" : "") ||
    (typeof blob.postalAddress === "string" ? blob.postalAddress : ""),
  ).trim();
  if (!postalAddress) {
    return NextResponse.json(
      { ok: false, error: "Add your postal address in Bulk Email settings first — every bulk email must carry it in the footer (legal requirement)." },
      { status: 400 },
    );
  }
  const body = await req.json().catch(() => ({}));
  let campaignId = String(body.campaignId || "");
  let queued: { id: string; email: string; token: string }[] = [];

  if (campaignId) {
    // Resume: only recipients still queued for this user's campaign.
    const { data: camp } = await admin
      .from("email_campaigns")
      .select("id, subject, template")
      .eq("id", campaignId)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (!camp) return NextResponse.json({ ok: false, error: "Campaign not found." }, { status: 404 });
    const { data: rows } = await admin
      .from("email_recipients")
      .select("id, email, token")
      .eq("campaign_id", campaignId)
      .eq("status", "queued")
      .order("created_at", { ascending: true });
    queued = (rows || []) as typeof queued;
    // Resume reuses the campaign's stored subject/template via the
    // campaign row; the body is re-supplied by the client.
    (body as Record<string, unknown>).subject = camp.subject;
    (body as Record<string, unknown>).template = camp.template;
  } else {
    const subject = String(body.subject || "").trim().slice(0, 200);
    const template = ["simple", "announcement", "offer"].includes(String(body.template)) ? String(body.template) : "simple";
    const bodyHtml = String(body.bodyHtml || "").slice(0, 100_000);
    if (!subject || !bodyHtml) {
      return NextResponse.json({ ok: false, error: "Subject and message are required." }, { status: 400 });
    }
    // Auto-drain is opt-in per campaign (default off) and text-only:
    // attachments are deliberately never stored for draining.
    const autoDrain = body.autoDrain === true;
    if (autoDrain && isPlatform) {
      // Platform sender never auto-drains: the drain cron has no
      // per-campaign Reply-To to use, and queued platform mail continues
      // with manual Resume instead. Refuse loudly, never silently.
      return NextResponse.json({ ok: false, error: "Auto-drain is not available with the platform sender — use manual Resume for queued mail." }, { status: 400 });
    }
    const rawList = Array.isArray(body.recipients) ? body.recipients.join("\n") : String(body.recipients || "");
    // Store the full supplied list (bounded by MAX_CAMPAIGN_RECIPIENTS):
    // previously manual campaigns stored only the first 50, so the
    // panel's auto-continue/Resume loop could never reach the rest of
    // a pasted list. Per-call sending is still bounded by the daily
    // budget + 50s deadline below, so this changes storage only — the
    // daily cap, blocklist, and send logic are untouched.
    let emails = extractEmails(rawList).slice(0, MAX_CAMPAIGN_RECIPIENTS);
    if (!emails.length) {
      return NextResponse.json({ ok: false, error: "No valid email addresses in the list." }, { status: 400 });
    }
    // Attachments: at most 3 files, 2 MB raw total (validated here for
    // new campaigns; the same validation runs for resumes below).
    const newAttachments: Attachment[] = Array.isArray(body.attachments) ? body.attachments.slice(0, 3) : [];
    let attachBytes = 0;
    for (const a of newAttachments) {
      if (!attachmentAllowed(String(a?.name || ""))) {
        return NextResponse.json({ ok: false, error: `Attachment type not allowed: ${String(a?.name || "file")}. Use PDF, images, or Office documents (no executables, scripts, HTML, or macro files).` }, { status: 400 });
      }
      const content = String(a?.content || "");
      attachBytes += Math.floor((content.length * 3) / 4);
      if (attachBytes > MAX_ATTACH_BYTES) {
        return NextResponse.json({ ok: false, error: "Attachments total over 2 MB." }, { status: 400 });
      }
    }
    if (autoDrain && newAttachments.length > 0) {
      // Refuse loudly instead of silently dropping attachments: the
      // drain cron has no client to re-supply them from.
      return NextResponse.json({ ok: false, error: "Auto-drain is text-only; campaigns with attachments use manual Resume." }, { status: 400 });
    }
    // Never send to a business/person that unsubscribed, even if the
    // user pasted them again.
    const blocklist = await getBlocklist();
    const blocked: string[] = [];
    const sendable: string[] = [];
    for (const email of emails) {
      if (isBlocked({ email }, blocklist)) blocked.push(email);
      else sendable.push(email);
    }
    emails = sendable;
    // Auto-drain is the ONE case where the body is persisted — and
    // only encrypted, with the same AES helper as provider credentials
    // (see supabase/email-autodrain.sql). The columns are added to the
    // insert object only when opted in, so every other campaign insert
    // works exactly as before even if the migration is not applied yet.
    const insertRow: Record<string, unknown> = {
      user_id: auth.user.id,
      subject,
      template,
      status: "sending",
      total: emails.length + blocked.length,
    };
    if (autoDrain) {
      insertRow.auto_drain = true;
      insertRow.body_enc = encryptSecret(bodyHtml);
    }
    const { data: camp } = await admin
      .from("email_campaigns")
      .insert(insertRow)
      .select("id")
      .single();
    if (!camp) {
      return NextResponse.json(
        {
          ok: false,
          error: autoDrain
            ? "Auto-drain is not enabled yet — the site owner must apply supabase/email-autodrain.sql first."
            : "Could not create the campaign.",
        },
        { status: 502 },
      );
    }
    campaignId = camp.id as string;
    const rows = emails.map((email) => ({
      campaign_id: campaignId,
      user_id: auth.user.id,
      email,
      token: hashToken(),
      status: "queued",
    }));
    const blockedRows = blocked.map((email) => ({
      campaign_id: campaignId,
      user_id: auth.user.id,
      email,
      token: hashToken(),
      status: "blocked",
    }));
    if (rows.length) await admin.from("email_recipients").insert(rows);
    if (blockedRows.length) await admin.from("email_recipients").insert(blockedRows);
    queued = rows.map((r) => ({ id: "", email: r.email, token: r.token }));
    // The body is deliberately NOT persisted on the campaign row
    // (bodies + attachments can be large); resume re-supplies them.
  }

  // Daily cap: sent today by this user.
  const today = new Date().toISOString().slice(0, 10) + "T00:00:00.000Z";
  const { count: sentToday } = await admin
    .from("email_recipients")
    .select("id", { count: "exact", head: true })
    .eq("user_id", auth.user.id)
    .eq("status", "sent")
    .gte("created_at", today);
  const budget = Math.max(0, (DAILY_CAPS[isPlatform ? "platform" : creds.provider] ?? 300) - (sentToday || 0));
  // Attachments come from the request on both paths (new + resume).
  const attachments: Attachment[] = Array.isArray(body.attachments) ? (body.attachments as Attachment[]).slice(0, 3) : [];
  {
    let total = 0;
    for (const a of attachments) {
      if (!attachmentAllowed(String(a?.name || ""))) {
        return NextResponse.json({ ok: false, error: `Attachment type not allowed: ${String(a?.name || "file")}.` }, { status: 400 });
      }
      total += Math.floor((String(a?.content || "").length * 3) / 4);
    }
    if (total > MAX_ATTACH_BYTES) {
      return NextResponse.json({ ok: false, error: "Attachments total over 2 MB." }, { status: 400 });
    }
  }
  const subject = String(body.subject || "");
  const template = String(body.template || "simple");
  const bodyHtml = String(body.bodyHtml || "");
  const text = bodyHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  // Re-read queued rows with ids (the insert above didn't return them
  // for the new-campaign path when rows were built client-side).
  if (!queued.length || !queued[0].id) {
    const { data: rows } = await admin
      .from("email_recipients")
      .select("id, email, token")
      .eq("campaign_id", campaignId)
      .eq("status", "queued")
      .order("created_at", { ascending: true });
    queued = (rows || []) as typeof queued;
  }

  let sent = 0;
  let failed = 0;
  const meta = (body.recipientMeta && typeof body.recipientMeta === "object")
    ? body.recipientMeta as Record<string, { name?: string; company?: string }>
    : {};
  const personalize = (tpl: string, email: string) => {
    const m = meta[email] || {};
    const name = String(m.name || email.split("@")[0].replace(/[._-]+/g, " ")).trim();
    return tpl
      .replace(/\{\{\s*name\s*\}\}/gi, name)
      .replace(/\{\{\s*company\s*\}\}/gi, String(m.company || ""))
      .replace(/\{\{\s*email\s*\}\}/gi, email);
  };
  const sendOneTo = async (r: { id: string; email: string; token: string }) => {
    const html = rewriteLinks(buildHtml({ template, bodyHtml: personalize(bodyHtml, r.email), token: r.token, senderName: fromName, postalAddress }), r.token);
    try {
      await sendOne(creds, {
        fromName,
        fromEmail,
        replyTo,
        to: r.email,
        subject: personalize(subject, r.email),
        html,
        text: personalize(text, r.email),
        attachments,
      });
      await admin.from("email_recipients").update({ status: "sent" }).eq("id", r.id);
      sent += 1;
      void fireWebhook(settings.webhookUrl, { event: "sent", campaignId, email: r.email });
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 300) : "Send failed";
      await admin.from("email_recipients").update({ status: "failed", error: msg }).eq("id", r.id);
      failed += 1;
      void fireWebhook(settings.webhookUrl, { event: "failed", campaignId, email: r.email, error: msg });
    }
  };

  // Concurrency 5, hard stop at the deadline: anything unsent stays
  // queued and the panel offers Resume (which sends only queued rows).
  const todo = queued.slice(0, budget);
  for (let i = 0; i < todo.length; i += 5) {
    if (Date.now() - t0 > SEND_DEADLINE_MS) break;
    const batch = todo.slice(i, i + 5);
    await Promise.all(batch.map(sendOneTo));
    if (Date.now() - t0 > SEND_DEADLINE_MS) break;
  }
  const remaining = todo.length - sent - failed;
  // Status counts MUST come from exact-count queries, not from fetching
  // rows: PostgREST pages unbounded selects (default 1000 rows), so a
  // row fetch undercounts any campaign over 1000 recipients — and the
  // 5000-recipient cap makes that a real case. An undercounted queued
  // total would flip a still-queued campaign to "done" and wipe its
  // auto-drain body while recipients were still queued.
  const countStatus = async (s: string): Promise<number> => {
    const { count } = await admin
      .from("email_recipients")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campaignId)
      .eq("status", s);
    return count || 0;
  };
  const queuedCount = await countStatus("queued");
  const sentCount = await countStatus("sent");
  const failedCount = await countStatus("failed");
  const blockedCount = await countStatus("blocked");
  await admin
    .from("email_campaigns")
    .update({
      status: queuedCount > 0 ? "partial" : "done",
      sent: sentCount,
      failed: failedCount,
    })
    .eq("id", campaignId);
  // Auto-drain bodies must not linger: once nothing is queued, clear
  // the encrypted body. Best-effort and result-ignored on purpose —
  // before the auto-drain migration is applied this update errors on
  // the missing column, and the status update above must still stand.
  if (queuedCount === 0) {
    await admin.from("email_campaigns").update({ body_enc: null }).eq("id", campaignId);
  }
  return NextResponse.json({
    ok: true,
    data: {
      campaignId,
      sent,
      failed,
      queued: queuedCount,
      blocked: blockedCount,
      deadlineHit: remaining > 0,
    },
  });
}
