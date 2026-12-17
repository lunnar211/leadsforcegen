"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

type Settings = { provider: string; senderName: string; senderEmail: string; webhookUrl: string | null; keySet: boolean; replyTo: string | null; postalAddress?: string; googleContacts?: boolean };
type Campaign = { id: string; subject: string; template: string; status: string; total: number; sent: number; failed: number; opened: number; clicked: number; unsubscribed: number; created_at: string; auto_drain?: boolean };
type RecipientRow = { email: string; status: string; opened_at: string | null; clicked_at: string | null; unsubscribed_at: string | null; error: string | null };

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
function extract(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of raw.match(EMAIL_RE) || []) {
    const e = m.toLowerCase();
    if (!e.includes("..") && !seen.has(e)) { seen.add(e); out.push(e); }
  }
  return out;
}
// Transparency for what extraction drops before any verification runs:
// raw regex matches that are malformed (contain "..") or repeats of an
// address already kept. These never enter the "found" count, so they are
// reported separately and never mixed into the found buckets below.
function pasteStats(raw: string): { duplicates: number; malformed: number } {
  const seen = new Set<string>();
  let duplicates = 0;
  let malformed = 0;
  for (const m of raw.match(EMAIL_RE) || []) {
    const e = m.toLowerCase();
    if (e.includes("..")) { malformed++; continue; }
    if (seen.has(e)) { duplicates++; continue; }
    seen.add(e);
  }
  return { duplicates, malformed };
}
// The server's extractEmails applies a stricter shape check than the
// client's extract() above (empty local/domain, domain starting or ending
// with a dot). Addresses failing it are never verified, so they get their
// own bucket instead of vanishing from the counts.
function serverShapeOk(email: string): boolean {
  const [local, domain] = email.split("@");
  return !!local && !!domain && !domain.startsWith(".") && !domain.endsWith(".");
}
function toHtml(text: string): string {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const linked = esc.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
  return linked.replace(/\n/g, "<br>");
}

export default function BulkEmail() {
  const [plan, setPlan] = useState<string | null>(null);
  // Fail closed: the Pro panel must never render on an unknown plan.
  // Before this, a signed-out visitor (whose /api/usage call 401s)
  // kept plan === null forever and saw the full compose UI — the gate
  // below only hid it once a plan actually loaded. Now the panel
  // renders only after load() confirms plan === "pro"; anything else
  // (free, signed-out, or a failed plan fetch) gets the upsell.
  // Server-side gating is not possible with the current Bearer-token
  // (localStorage) auth, so the API routes remain the enforcement
  // point — this gate only stops the panel itself leaking to non-Pro
  // eyes. Data can never leak: every email route 401s/403s.
  const [planLoaded, setPlanLoaded] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  // SMTP (Gmail) is the default: it needs no API key — just a Gmail
  // address + app password. Brevo/Resend stay as alternatives below.
  const [prov, setProv] = useState("smtp");
  const [apiKey, setApiKey] = useState("");
  const [smtp, setSmtp] = useState({ host: "smtp.gmail.com", port: "587", user: "", pass: "" });
  const [senderName, setSenderName] = useState("");
  const [senderEmail, setSenderEmail] = useState("");
  // Platform sender is env-gated server-side: the option only renders
  // when /api/email/platform says the owner's address + key are set.
  // The address and key themselves never reach the browser.
  const [platformAvailable, setPlatformAvailable] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [postalAddress, setPostalAddress] = useState("");
  const [wantContacts, setWantContacts] = useState(false);
  const [googleMsg, setGoogleMsg] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [saveMsg, setSaveMsg] = useState("");

  const [template, setTemplate] = useState("simple");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [paste, setPaste] = useState("");
  const [extracted, setExtracted] = useState<string[]>([]);
  const [verified, setVerified] = useState<{ valid: string[]; invalid: string[]; blocked: string[]; disposable: string[]; notChecked: number } | null>(null);
  const [attachments, setAttachments] = useState<{ name: string; content: string; type: string }[]>([]);
  const [attachErr, setAttachErr] = useState("");
  // Auto-drain is opt-in per campaign (default off) and text-only.
  const [autoDrain, setAutoDrain] = useState(false);
  const [lastAutoDrain, setLastAutoDrain] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [sendResult, setSendResult] = useState<{ campaignId: string; sent: number; failed: number; queued: number; blocked: number } | null>(null);
  // One-click auto-continue loop state. The loop runs sequentially
  // (one /api/email/send call at a time) until the queue drains, the
  // server reports no progress (daily cap reached), an error occurs,
  // or the user presses Stop. sending stays true for the whole loop,
  // so the Send button is disabled throughout and the loop can never
  // be started twice (loopRef guards against overlapping calls too).
  const [loopActive, setLoopActive] = useState(false);
  const [loopBatch, setLoopBatch] = useState(0);
  const [loopSent, setLoopSent] = useState(0);
  const [loopFailed, setLoopFailed] = useState(0);
  const [loopTotal, setLoopTotal] = useState<number | null>(null);
  const [loopReason, setLoopReason] = useState<null | "done" | "cap" | "stopped" | "error">(null);
  const [failedDownload, setFailedDownload] = useState<string[] | null>(null);
  const loopRef = useRef(false);
  const stopRef = useRef(false);
  const [testSending, setTestSending] = useState(false);
  const [testMsg, setTestMsg] = useState("");
  const [testOk, setTestOk] = useState(false);

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [detail, setDetail] = useState<{ campaign: Campaign; recipients: RecipientRow[] } | null>(null);
  const [uploadMsg, setUploadMsg] = useState("");
  const [uploadErr, setUploadErr] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const verifyRef = useRef<() => Promise<void>>(async () => {});

  const headers = useCallback(async (): Promise<Record<string, string>> => {
    if (!supabase) return {};
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  const load = useCallback(async () => {
    const h = await headers();
    const u = await fetch("/api/usage", { headers: h }).then((r) => r.json()).catch(() => ({}));
    if (u.data) setPlan(u.data.plan as string);
    const s = await fetch("/api/email/settings", { headers: h }).then((r) => r.json()).catch(() => ({}));
    if (s.ok && s.data) {
      setSettings(s.data as Settings);
      setProv(s.data.provider);
      setSenderName(s.data.senderName);
      setSenderEmail(s.data.senderEmail);
      setReplyTo(s.data.replyTo || "");
      setPostalAddress(s.data.postalAddress || "");
      setWebhookUrl(s.data.webhookUrl || "");
    }
    const p = await fetch("/api/email/platform", { headers: h }).then((r) => r.json()).catch(() => ({}));
    if (p.ok && p.data) { setPlatformAvailable(!!p.data.available); setGoogleConfigured(!!p.data.googleConfigured); }
    const c = await fetch("/api/email/campaigns", { headers: h }).then((r) => r.json()).catch(() => ({}));
    if (c.ok) setCampaigns(c.data as Campaign[]);
    setPlanLoaded(true);
  }, [headers]);

  useEffect(() => {
    (async () => {
      await load();
      const g = new URLSearchParams(window.location.search).get("google");
      if (g === "connected") setGoogleMsg("Google account connected. Send a test email to yourself below, then upload your list.");
      else if (g === "expired") setGoogleMsg("That Google connect link expired — tap Connect Google account again.");
      else if (g === "error") setGoogleMsg("Google connect did not finish. Try again, or use Brevo/platform below.");
    })();
  }, [load]);

  async function saveSettings() {
    setSaveMsg("");
    const h = await headers();
    const payload: Record<string, unknown> = { provider: prov, senderName, senderEmail, webhookUrl, postalAddress };
    if (prov === "platform") { payload.senderEmail = ""; payload.replyTo = replyTo; }
    else if (prov === "smtp") { payload.host = smtp.host; payload.port = smtp.port; payload.user = smtp.user; payload.pass = smtp.pass; }
    else payload.apiKey = apiKey;
    const r = await fetch("/api/email/settings", { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((x) => x.json()).catch(() => ({}));
    setSaveMsg(r.ok ? (prov === "platform" ? "Platform sender saved. No credentials needed on your side." : "Settings saved. Your credentials are stored encrypted.") : (r.error || "Could not save settings."));
    if (r.ok) void load();
  }

  async function testSend() {
    setTestSending(true);
    setTestMsg("");
    const h = await headers();
    const r = await fetch("/api/email/test", { method: "POST", headers: h }).then((x) => x.json()).catch(() => ({}));
    setTestSending(false);
    if (r.ok) {
      setTestOk(true);
      setTestMsg(`Test email sent to ${r.data?.to || senderEmail}. Check your inbox (and spam folder).`);
    } else {
      setTestOk(false);
      setTestMsg(r.error || "Test email failed.");
    }
  }

  function onCsvFile(f: File | undefined) {
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPaste((p) => (p ? p + "\n" : "") + String(reader.result || ""));
      setUploadMsg(`Loaded ${f.name} — verifying automatically…`);
      setTimeout(() => void verifyRef.current(), 300);
    };
    reader.readAsText(f);
  }

  // JSON recipient upload. Accepted shapes, all collected into plain
  // email strings and appended to the paste box, so they flow through the
  // EXACT same downstream pipeline as CSV/pasted addresses (email-only
  // filter, dedupe, MX verify, caps, blocklist, footers, batching):
  //   ["a@example.com", "b@example.com"]
  //   [{ "email": "a@example.com", ... }, ...]
  //   { "emails": [ ...either of the above... ] }
  // Anything else gets a plain error and nothing is appended.
  function collectJsonEmails(value: unknown): string[] {
    const fromArray = (arr: unknown[]): string[] => {
      const out: string[] = [];
      for (const item of arr) {
        if (typeof item === "string") out.push(item);
        else if (item && typeof item === "object" && typeof (item as { email?: unknown }).email === "string") {
          out.push((item as { email: string }).email);
        }
      }
      return out;
    };
    if (Array.isArray(value)) return fromArray(value);
    if (value && typeof value === "object" && Array.isArray((value as { emails?: unknown }).emails)) {
      return fromArray((value as { emails: unknown[] }).emails);
    }
    return [];
  }

  function isJsonShape(value: unknown): boolean {
    if (Array.isArray(value)) return true;
    return !!(value && typeof value === "object" && Array.isArray((value as { emails?: unknown }).emails));
  }

  async function onJsonFile(f: File | undefined) {
    if (!f) return;
    setUploadMsg("");
    setUploadErr("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(await f.text());
    } catch {
      setUploadErr("Could not read that file as JSON. Check the file and try again.");
      return;
    }
    if (!isJsonShape(parsed)) {
      setUploadErr("That JSON file doesn't contain an emails list. Use an array of email addresses, an array of objects with an email field, or an object with an emails array.");
      return;
    }
    const emails = collectJsonEmails(parsed);
    if (!emails.length) {
      setUploadErr("No email addresses found in that JSON file.");
      return;
    }
    setPaste((p) => (p ? p + "\n" : "") + emails.join("\n"));
    setUploadMsg(`Added ${emails.length} email ${emails.length === 1 ? "address" : "addresses"} from ${f.name} — run Filter & verify to check them.`);
  }

  function onListFile(f: File | undefined) {
    if (!f) return;
    setUploadMsg("");
    setUploadErr("");
    if (/\.json$/i.test(f.name)) void onJsonFile(f);
    else onCsvFile(f);
  }

  async function verify() {
    const list = extract(paste);
    setExtracted(list);
    if (!list.length) { setVerified({ valid: [], invalid: [], blocked: [], disposable: [], notChecked: 0 }); return; }
    const h = await headers();
    const r = await fetch("/api/email/verify", { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ emails: list }) }).then((x) => x.json()).catch(() => ({}));
    if (r.ok) setVerified({ valid: r.data.valid as string[], invalid: r.data.invalid as string[], blocked: (r.data.blocked as string[] | undefined) ?? [], disposable: (r.data.disposable as string[] | undefined) ?? [], notChecked: Number(r.data.notChecked || 0) });
  }

  // Keep the latest verify() reachable from the file-upload timer
  // (which fires outside render) without writing a ref during render.
  useEffect(() => { verifyRef.current = verify; });

  // Download ONLY the verified-valid set, generated client-side from the
  // list Filter & verify already computed. Dead, blocked, duplicate,
  // malformed and not-checked addresses are never in the file. No new
  // API route, no new server storage of the list.
  function downloadVerified(format: "csv" | "txt") {
    const list = verified?.valid ?? [];
    if (!list.length) return;
    const content = format === "csv" ? `email\n${list.join("\n")}\n` : `${list.join("\n")}\n`;
    const blob = new Blob([content], { type: format === "csv" ? "text/csv;charset=utf-8" : "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = format === "csv" ? "verified-emails.csv" : "verified-emails.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function downloadInvalid() {
    if (!verified) return;
    const rows = [
      ...verified.invalid.map((e) => `${e},no mail server`),
      ...verified.disposable.map((e) => `${e},disposable/temp address`),
      ...verified.blocked.map((e) => `${e},unsubscribed/blocked`),
    ];
    if (!rows.length) return;
    const blob = new Blob([`email,reason\n${rows.join("\n")}\n`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "invalid-emails.csv";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  async function connectGoogle() {
    setGoogleMsg("");
    const h = await headers();
    const r = await fetch("/api/email/google/start", { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ contacts: wantContacts }) }).then((x) => x.json()).catch(() => ({}));
    if (r.ok && r.data?.url) window.location.href = r.data.url as string;
    else setGoogleMsg(r.error || "Google connect could not start.");
  }

  async function importGoogleContacts() {
    setGoogleMsg("Importing your Google Contacts…");
    const h = await headers();
    const r = await fetch("/api/email/google/contacts", { method: "POST", headers: h }).then((x) => x.json()).catch(() => ({}));
    if (r.ok && Array.isArray(r.data?.emails)) {
      setPaste((p) => (p ? p + "\n" : "") + (r.data.emails as string[]).join("\n"));
      setGoogleMsg(`Imported ${r.data.count} contact emails — verifying automatically…`);
      setTimeout(() => void verifyRef.current(), 300);
    } else setGoogleMsg(r.error || "Contacts import failed.");
  }

  async function onAttach(files: FileList | null) {
    setAttachErr("");
    if (!files) return;
    const picked = Array.from(files).slice(0, 3);
    const encoded: { name: string; content: string; type: string }[] = [];
    let total = 0;
    for (const f of picked) {
      total += f.size;
      if (total > 2 * 1024 * 1024) { setAttachErr("Attachments total over 2 MB."); return; }
      const buf = await f.arrayBuffer();
      let bin = "";
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      encoded.push({ name: f.name, content: btoa(bin), type: f.type });
    }
    setAttachments(encoded);
  }

  async function stopAutoDrain(id: string) {
    const h = await headers();
    const r = await fetch("/api/email/campaigns", { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ campaignId: id, action: "stop" }) }).then((x) => x.json()).catch(() => ({}));
    if (r.ok) void load();
    else setSendError(r.error || "Could not stop auto-drain.");
  }

  // One-click send: one Send click drains the whole list. Each
  // /api/email/send call sends up to the remaining daily budget within
  // its 50s server deadline and leaves the rest queued; this loop then
  // resumes the same campaign (same campaignId) until the queue is
  // empty. The server's daily cap is the authority on every call — the
  // loop never retries past it, splits requests to dodge it, or changes
  // it: a call that moves nothing while rows are still queued means
  // the budget is exhausted, so the loop stops as cap-reached.
  async function send(resumeId?: string) {
    if (loopRef.current) return;
    loopRef.current = true;
    stopRef.current = false;
    setSending(true);
    setSendError("");
    setSendResult(null);
    setFailedDownload(null);
    setLoopActive(true);
    setLoopBatch(0);
    setLoopSent(0);
    setLoopFailed(0);
    setLoopTotal(null);
    setLoopReason(null);
    setLastAutoDrain(!resumeId && autoDrain);
    const h = await headers();
    let campaignId: string | undefined = resumeId;
    let cumulativeSent = 0;
    let cumulativeFailed = 0;
    let total: number | null = null;
    let lastQueued = 0;
    let lastBlocked = 0;
    let reason: "done" | "cap" | "stopped" | "error" = "done";
    let batch = 0;
    while (true) {
      if (stopRef.current) { reason = "stopped"; break; }
      batch += 1;
      setLoopBatch(batch);
      const payload: Record<string, unknown> = campaignId
        ? { campaignId, subject, template, bodyHtml: toHtml(message), attachments }
        : { subject, template, bodyHtml: toHtml(message), recipients: verified?.valid ?? extracted, attachments, autoDrain };
      const r = await fetch("/api/email/send", { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((x) => x.json()).catch(() => ({}));
      if (!r.ok) {
        reason = "error";
        setSendError(r.error || "Send failed. Check your provider settings and try again.");
        break;
      }
      campaignId = r.data.campaignId as string;
      cumulativeSent += r.data.sent as number;
      cumulativeFailed += r.data.failed as number;
      lastQueued = r.data.queued as number;
      lastBlocked = r.data.blocked as number;
      if (total === null) total = (r.data.sent as number) + (r.data.failed as number) + (r.data.queued as number) + (r.data.blocked as number);
      setLoopSent(cumulativeSent);
      setLoopFailed(cumulativeFailed);
      setLoopTotal(total);
      setSendResult({ campaignId, sent: cumulativeSent, failed: cumulativeFailed, queued: lastQueued, blocked: lastBlocked });
      if (lastQueued === 0) { reason = "done"; break; }
      if (stopRef.current) { reason = "stopped"; break; }
      // No progress while rows are still queued: the server's daily
      // budget is exhausted. Stop as cap-reached, never retry past it.
      if (r.data.sent === 0 && r.data.failed === 0) { reason = "cap"; break; }
    }
    setLoopReason(reason);
    setLoopActive(false);
    setSending(false);
    loopRef.current = false;
    if (campaignId) void load();
    // Failed-address download: the send response carries counts only,
    // so fetch the campaign's existing detail view (the same route the
    // panel already uses) and offer the failed set only when the
    // fetched list provably covers the whole campaign — the detail
    // route caps at 500 rows, so a truncated list must never become a
    // partial retry file.
    if (cumulativeFailed > 0 && campaignId) {
      const d = await fetch(`/api/email/campaigns?campaignId=${encodeURIComponent(campaignId)}`, { headers: h }).then((x) => x.json()).catch(() => ({}));
      if (d.ok && Array.isArray(d.data?.recipients) && d.data.recipients.length >= (d.data.campaign?.total ?? 0)) {
        const failed = (d.data.recipients as { email: string; status: string }[]).filter((r) => r.status === "failed").map((r) => r.email);
        if (failed.length) setFailedDownload(failed);
      }
    }
  }

  function stopSendLoop() {
    stopRef.current = true;
  }

  function downloadFailed() {
    const list = failedDownload ?? [];
    if (!list.length) return;
    const blob = new Blob([`email\n${list.join("\n")}\n`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "failed-emails.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function openCampaign(id: string) {
    const h = await headers();
    const r = await fetch(`/api/email/campaigns?campaignId=${encodeURIComponent(id)}`, { headers: h }).then((x) => x.json()).catch(() => ({}));
    if (r.ok) setDetail(r.data);
  }

  if (!planLoaded) {
    return (
      <main className="mx-auto w-full max-w-[900px] px-4 py-6 sm:py-10">
        <h1 className="text-3xl font-bold">Bulk Email</h1>
        <section className="card mt-6 space-y-4 p-4 sm:p-5">
          <p className="text-muted">Loading…</p>
        </section>
      </main>
    );
  }

  if (plan !== "pro") {
    return (
      <main className="mx-auto w-full max-w-[900px] px-4 py-6 sm:py-10">
        <h1 className="text-3xl font-bold">Bulk Email</h1>
        <section className="card mt-6 space-y-4 p-4 sm:p-5">
          <p className="text-muted">Bulk email is a Pro feature. Pro members get their own panel: compose, paste or upload contacts, track who opened and who clicked, attach files, and fire webhooks on every event.</p>
          <Link href="/checkout" className="btn-primary">Go Pro — $19/mo</Link>
        </section>
      </main>
    );
  }

  // Bucket breakdown for the recipients summary. Every found address lands
  // in exactly one bucket, so the buckets always sum to the found total:
  // valid + dead + blocked + shapeDropped + notChecked = extracted.length,
  // where notChecked is the remainder over the server's 200-per-check cap
  // (it verifies at most 200 per call). Blocked takes precedence over the
  // MX result for checked addresses, so a blocked address is never Valid;
  // shape-failed and over-cap addresses keep their existing buckets (the
  // server only checks the first 200 shape-passing addresses). Duplicates/
  // malformed tokens never entered "found", so they are reported separately.
  const dropStats = extracted.length > 0 ? pasteStats(paste) : { duplicates: 0, malformed: 0 };
  const shapeDropped = verified ? extracted.filter((e) => !serverShapeOk(e)).length : 0;
  const notChecked = verified ? verified.notChecked : 0;

  return (
    <main className="mx-auto w-full max-w-[900px] px-4 py-6 sm:py-10">
      <h1 className="text-3xl font-bold">Bulk Email</h1>
      <p className="mt-1 text-sm text-muted">Send only to people who gave you permission. Every mail carries an unsubscribe link, and unsubscribed addresses are never mailed again.</p>
      <p className="mt-2 text-sm text-muted">Why a provider at all? Email has to leave from a real mail server — there is no free keyless sender. A shared keyless server would get blacklisted within days and nobody&apos;s mail would arrive, so every mail here goes out through your own free provider account instead. This panel itself charges nothing per email: the daily ceiling is your provider&apos;s free tier (Gmail SMTP 500/day, Brevo 300/day, Resend 100/day). One Send click sends the whole list in automatic batches within your provider&apos;s daily cap — no Resume taps needed. A list bigger than one day&apos;s ceiling leaves the rest queued past the cap: Resume them tomorrow, or tick Auto-drain at compose time and the queue continues automatically each day instead — still never above your provider&apos;s daily cap. If the LeadsForceGen platform sender is offered above, it sends from the site&apos;s own verified address instead — same unsubscribe footer, same Brevo 300/day cap.</p>

      <section className="card mt-6 space-y-4 p-4 sm:p-5" aria-label="Provider settings">
        <h2 className="text-xl font-bold">Step 1 — Connect your sender</h2>
        <div className="rounded-lg border border-border p-4 space-y-3">
          <p className="font-medium">Easiest: connect your own Google account</p>
          <p className="text-sm text-muted">One tap, no app password. Mail sends from your Gmail address through Google&apos;s official API. Google&apos;s own limit is about 500 recipients/day on consumer Gmail (Workspace is higher) — anything over today&apos;s limit stays queued and continues tomorrow with Auto-drain, or switch to the platform sender for more volume. Nobody else can send from your account.</p>
          {settings?.provider === "gmail" ? (
            <p className="text-sm">Connected: <span className="font-medium">{settings.senderEmail}</span>{settings.googleContacts ? " · Google Contacts import allowed" : ""}</p>
          ) : null}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={wantContacts} onChange={(e) => setWantContacts(e.target.checked)} />
            <span>Also allow importing my Google Contacts (optional — Google will ask you separately)</span>
          </label>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-primary" onClick={() => void connectGoogle()}>
              {settings?.provider === "gmail" ? "Reconnect Google account" : "Connect Google account"}
            </button>
            {settings?.provider === "gmail" && settings.googleContacts && (
              <button type="button" className="btn-ghost" onClick={() => void importGoogleContacts()}>Import my Google Contacts</button>
            )}
          </div>
          {googleMsg && <p className="text-sm text-muted" role="status">{googleMsg}</p>}
          {!googleConfigured && (
            <div className="rounded-lg border border-border p-3 text-sm">
              <p className="font-medium">Site owner setup needed once (Google keys not in Vercel yet)</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Google Cloud Console → create/select project → enable Gmail API and People API.</li>
                <li>OAuth consent screen: External, add scopes gmail.send (+ contacts.readonly for import). Until Google verifies the app, only test users you add can connect.</li>
                <li>Credentials → OAuth client ID (Web) → redirect URI: https://leadsforcegen.vercel.app/api/email/google/callback</li>
                <li>Vercel → LeadsForceGen → Settings → Environment Variables: GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET (Production), then redeploy.</li>
                <li>For platform sending also set PLATFORM_SENDER_EMAIL, PLATFORM_BREVO_API_KEY and PLATFORM_POSTAL_ADDRESS.</li>
              </ol>
              <p className="mt-2 text-muted">Until then Brevo / platform / SMTP below still work.</p>
            </div>
          )}
        </div>
        <p className="text-sm font-medium">Or use another sender:</p>
        <div>
          <label className="label" htmlFor="be-prov">Provider</label>
          <select id="be-prov" className="input" value={prov} onChange={(e) => setProv(e.target.value)}>
            <option value="gmail">My connected Google account (Gmail API, ~500/day)</option>
            <option value="smtp">Gmail app password (SMTP, 500/day free)</option>
            <option value="brevo">Brevo — API key needed (300/day free)</option>
            <option value="resend">Resend — API key needed (100/day free)</option>
            {platformAvailable && <option value="platform">LeadsForceGen platform sender (no setup on your side)</option>}
          </select>
          {settings?.provider === "platform" && !platformAvailable && (
            <p className="mt-2 text-sm text-danger">The platform sender is currently unavailable on the server — pick another provider until the site owner configures it.</p>
          )}
        </div>
        {prov === "gmail" ? (
          <p className="text-sm text-muted">Sending as your connected Google account{settings?.senderEmail ? ` (${settings.senderEmail})` : ""}. Use the Connect button above to connect or reconnect. Save below only updates your sender name and postal address — your Google token is never shown here.</p>
        ) : prov === "platform" ? (
          <div className="space-y-4">
            <p className="text-sm text-muted">Mail sent with this option comes from the LeadsForceGen platform address — not from your personal address. No setup on your side: the platform address is verified by the site owner, and every mail still carries the unsubscribe footer. Replies go to your Reply-To address below, or to the platform address if you leave it blank. It needs no Gmail password or app password.</p>
            <div><label className="label" htmlFor="be-replyto">Reply-To email <span className="font-normal text-muted">(optional)</span></label><input id="be-replyto" className="input" placeholder="you@example.com" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} /></div>
          </div>
        ) : prov === "smtp" ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className="label" htmlFor="be-user">Gmail address</label><input id="be-user" className="input" placeholder="you@gmail.com" value={smtp.user} onChange={(e) => setSmtp({ ...smtp, user: e.target.value })} /></div>
              <div><label className="label" htmlFor="be-pass">Gmail app password</label><input id="be-pass" className="input" type="password" placeholder="16-character app password" value={smtp.pass} onChange={(e) => setSmtp({ ...smtp, pass: e.target.value })} autoComplete="off" /></div>
            </div>
            <div className="rounded-lg border border-border p-3 text-sm">
              <p className="font-medium">Gmail 2-Step Verification — read this first</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>SMTP cannot ask for your 2FA code, so Gmail uses app passwords instead — that is why your normal Gmail password does not work here.</li>
                <li>Turn ON 2-Step Verification first: Google Account → Security → 2-Step Verification. App passwords do not even appear until 2-step is on.</li>
                <li>Then Google Account → App passwords → generate one for Mail (16 characters).</li>
                <li>Paste that 16-character code into the “Gmail app password” field above — never your normal Gmail password, which Google blocks for SMTP.</li>
                <li>If sending fails with an auth or password error, generate a fresh app password in Google and re-save it here. Revoking an app password in Google stops sending until a new one is saved.</li>
              </ol>
              <p className="mt-2"><a className="underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">Open Google App passwords</a></p>
            </div>
            <details>
              <summary className="cursor-pointer text-sm font-medium">Advanced: custom mail server</summary>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <div><label className="label" htmlFor="be-host">SMTP host</label><input id="be-host" className="input" placeholder="smtp.gmail.com" value={smtp.host} onChange={(e) => setSmtp({ ...smtp, host: e.target.value })} /></div>
                <div><label className="label" htmlFor="be-port">Port</label><input id="be-port" className="input" placeholder="587" value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: e.target.value })} /></div>
              </div>
              <p className="mt-2 text-xs text-muted">Saved server details are never shown here; saving replaces them. For Gmail, leave these at smtp.gmail.com / 587.</p>
            </details>
          </div>
        ) : (
          <div>
            <p className="mb-2 text-sm text-muted">Brevo and Resend work by API key — that is their design, not a choice of this panel. Create a free account with them, copy the key, and paste it here.</p>
            <label className="label" htmlFor="be-key">API key {settings?.keySet ? "(saved — paste a new one to replace it)" : ""}</label><input id="be-key" className="input" type="password" placeholder={prov === "brevo" ? "xkeysib-…" : "re_…"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="be-sname">Sender name</label><input id="be-sname" className="input" value={senderName} onChange={(e) => setSenderName(e.target.value)} /></div>
          {prov !== "platform" && <div><label className="label" htmlFor="be-semail">Sender email</label><input id="be-semail" className="input" value={senderEmail} onChange={(e) => setSenderEmail(e.target.value)} /></div>}
        </div>
        <div><label className="label" htmlFor="be-postal">Your postal address <span className="font-normal text-muted">(required — shown in every email footer, legal requirement)</span></label><input id="be-postal" className="input" placeholder="Business name, street, city, country" value={postalAddress} onChange={(e) => setPostalAddress(e.target.value)} /></div>
        <div><label className="label" htmlFor="be-hook">Webhook URL <span className="font-normal text-muted">(optional — gets sent/opened/clicked/unsubscribed events)</span></label><input id="be-hook" className="input" placeholder="https://your-site.com/hooks/email" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} /></div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary" onClick={() => void saveSettings()}>Save settings</button>
          <button type="button" className="btn-ghost" disabled={testSending || !settings?.keySet} onClick={() => void testSend()}>
            {testSending ? "Sending test…" : "Send test email to myself"}
          </button>
        </div>
        {!settings?.keySet && <p className="text-xs text-muted">Save your settings first — the test email goes to {prov === "platform" ? "your account email" : "your sender address"} using those saved settings.</p>}
        {saveMsg && <p className="text-sm text-muted">{saveMsg}</p>}
        {testMsg && <p className={`text-sm ${testOk ? "text-success" : "text-danger"}`} role={testOk ? "status" : "alert"}>{testMsg}</p>}
      </section>

      <section className="card mt-6 space-y-4 p-4 sm:p-5" aria-label="Compose campaign">
        <h2 className="text-xl font-bold">Step 3 — Write your message</h2>
        <div><label className="label" htmlFor="be-tpl">Template</label><select id="be-tpl" className="input" value={template} onChange={(e) => setTemplate(e.target.value)}><option value="simple">Simple</option><option value="announcement">Announcement</option><option value="offer">Offer</option></select></div>
        <div><label className="label" htmlFor="be-subj">Subject</label><input id="be-subj" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
        <div><label className="label" htmlFor="be-msg">Message</label><textarea id="be-msg" className="input min-h-[160px]" placeholder="Write your message. Links become clickable and tracked automatically." value={message} onChange={(e) => setMessage(e.target.value)} />
        <p className="mt-1 text-xs text-muted">Personalize with {"{{name}}"}, {"{{company}}"} and {"{{email}}"} — filled per recipient at send time.</p></div>
        {(subject || message) && (
          <div className="rounded-lg border border-border p-4">
            <p className="text-xs font-medium text-muted">Preview</p>
            <p className="mt-1 font-semibold">{subject || "(no subject)"}</p>
            <div className="mt-2 text-sm whitespace-pre-wrap">{message}</div>
            <p className="mt-3 border-t border-border pt-2 text-xs text-muted">You received this email from {senderName || "you"}. Unsubscribe link and your postal address are added automatically to every mail.</p>
          </div>
        )}
        <div>
          <label className="label" htmlFor="be-files">Attachments <span className="font-normal text-muted">(up to 3 files, 2 MB total; PDF/images/Office documents only — no executables or macro files)</span></label>
          <input id="be-files" className="input" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.txt,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods" onChange={(e) => void onAttach(e.target.files)} />
          {attachErr && <p className="field-error">{attachErr}</p>}
          {attachments.length > 0 && <p className="mt-1 text-xs text-muted">{attachments.map((a) => a.name).join(", ")}</p>}
        </div>
        <div className="space-y-1">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={autoDrain} disabled={attachments.length > 0 || prov === "platform"} onChange={(e) => setAutoDrain(e.target.checked)} />
            <span>
              <span className="font-medium">Auto-drain daily until done</span>
              <span className="block text-muted">Auto-drain sends up to your provider&apos;s daily limit each day until the list is done. It never exceeds the daily cap. No manual Resume clicks needed (up to 5,000 recipients per auto-drain campaign).</span>
            </span>
          </label>
          {attachments.length > 0 && <p className="text-sm text-muted">Auto-drain is text-only; campaigns with attachments use manual Resume.</p>}
          {prov === "platform" && <p className="text-sm text-muted">Auto-drain is not available with the platform sender — queued mail continues with manual Resume.</p>}
        </div>
      </section>

      <section className="card mt-6 space-y-4 p-4 sm:p-5" aria-label="Recipients">
        <h2 className="text-xl font-bold">Step 2 — Your list: upload, then auto-verify</h2>
        <div>
          <label className="label" htmlFor="be-paste">Paste emails (any text — only email addresses are kept)</label>
          <textarea id="be-paste" className="input min-h-[120px]" placeholder={"anna@example.com, ben@example.com\n…or paste a whole list"} value={paste} onChange={(e) => setPaste(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="be-csv">Or upload a CSV or JSON file <span className="font-normal text-muted">(Excel: save as CSV first; JSON: an array of emails, an array of objects with an email field, or an object with an emails array)</span></label>
          <input id="be-csv" ref={fileRef} className="input" type="file" accept=".csv,.txt,.json" onChange={(e) => onListFile(e.target.files?.[0])} />
          {uploadErr && <p className="field-error">{uploadErr}</p>}
          {uploadMsg && <p className="mt-1 text-xs text-muted">{uploadMsg}</p>}
        </div>
        <button type="button" className="btn-primary w-full sm:w-auto" onClick={() => void verify()}>Filter &amp; verify</button>
        {extracted.length > 0 && (
          <div className="space-y-1 text-sm text-muted">
            <p>Found {extracted.length} unique addresses{verified ? ":" : " — verifying…"}</p>
            {verified && (
              <>
                <p>Valid (mail server exists): {verified.valid.length}</p>
                <p>Dead (no mail server): {verified.invalid.length}</p>
                {verified.disposable.length > 0 && <p>Disposable/temp addresses (removed): {verified.disposable.length}</p>}
                {verified.blocked.length > 0 && <p>Blocked (blocked via unsubscribe — can never be mailed): {verified.blocked.length}</p>}
                {shapeDropped > 0 && <p>Not checked (failed the server&apos;s stricter shape check): {shapeDropped}</p>}
                {notChecked > 0 && <p>Not checked (over the 1,000-per-check limit — check the rest in a smaller batch, or send only the verified set): {notChecked}</p>}
              </>
            )}
            {(dropStats.duplicates > 0 || dropStats.malformed > 0) && (
              <p>Also dropped from your paste before checking: {dropStats.duplicates} duplicates, {dropStats.malformed} malformed tokens.</p>
            )}
          </div>
        )}
        {verified && verified.invalid.length > 0 && (
          <p className="text-sm text-muted break-words">Dead addresses (won&apos;t be sent): {verified.invalid.slice(0, 20).join(", ")}{verified.invalid.length > 20 ? `, and ${verified.invalid.length - 20} more` : ""}</p>
        )}
        {verified && (
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-ghost flex-1 sm:flex-none" disabled={verified.valid.length === 0} onClick={() => downloadVerified("csv")}>
              Download verified (CSV{verified.valid.length > 0 ? `, ${verified.valid.length}` : ""})
            </button>
            <button type="button" className="btn-ghost flex-1 sm:flex-none" disabled={verified.invalid.length + verified.disposable.length + verified.blocked.length === 0} onClick={() => downloadInvalid()}>
              Download invalid rows (CSV)
            </button>
            <button type="button" className="btn-ghost flex-1 sm:flex-none" disabled={verified.valid.length === 0} onClick={() => downloadVerified("txt")}>
              Download verified (TXT{verified.valid.length > 0 ? `, ${verified.valid.length}` : ""})
            </button>
          </div>
        )}
        {verified && verified.valid.length === 0 && (
          <p className="text-sm text-muted">No verified addresses to download or send yet.</p>
        )}
        <button type="button" className="btn-primary btn-block" disabled={sending || !(verified?.valid.length || extracted.length)} onClick={() => void send()}>
          {sending ? "Sending…" : `Send to all ${(verified?.valid ?? extracted).length} recipients`}
        </button>
        <p className="text-sm text-muted">One click sends the whole list in automatic batches, within your provider&apos;s daily cap — no Resume taps needed unless the cap is hit.</p>
        {sendError && <p className="rounded-[var(--radius)] bg-danger-bg p-3 text-sm text-danger" role="alert">{sendError}</p>}
        {loopActive && (
          <div className="rounded-lg border border-border p-3 text-sm">
            <p>Sending batch {loopBatch}… Sent {loopSent}{loopTotal !== null ? ` of ${loopTotal}` : ""} · Failed {loopFailed}{sendResult ? ` · Still queued: ${sendResult.queued}` : ""}</p>
            <button type="button" className="btn-ghost mt-2 px-3 py-1.5 text-xs" onClick={() => stopSendLoop()}>Stop sending</button>
          </div>
        )}
        {!loopActive && sendResult && (
          <div className="rounded-lg border border-border p-3 text-sm">
            <p>Sent: {sendResult.sent} · Failed: {sendResult.failed} · Still queued: {sendResult.queued} · Blocked (unsubscribed): {sendResult.blocked}</p>
            {loopReason === "done" && <p className="mt-2 text-muted">All done — every address is sent, failed, or blocked. Nothing is left queued.</p>}
            {loopReason === "cap" && sendResult.queued > 0 && <p className="mt-2 text-muted">Daily cap reached — {sendResult.queued} still queued. They continue when you Resume tomorrow after the cap resets. For future campaigns, tick Auto-drain before sending so queued mail continues automatically each day.</p>}
            {loopReason === "stopped" && sendResult.queued > 0 && <p className="mt-2 text-muted">Stopped by you — {sendResult.queued} still queued. Resume continues from where it stopped.</p>}
            {loopReason === "error" && sendResult.queued > 0 && <p className="mt-2 text-muted">Stopped on an error — {sendResult.queued} still queued. Check your provider settings, then Resume.</p>}
            {loopReason === "error" && sendResult.queued === 0 && <p className="mt-2 text-muted">Stopped on an error, but nothing is left queued.</p>}
            {sendResult.queued > 0 && lastAutoDrain && (
              <p className="mt-2 text-muted">Auto-drain is on — the rest will send automatically each day within your provider&apos;s cap. You can stop it from the campaign list below.</p>
            )}
            <div className="mt-2 flex flex-wrap gap-3">
              {sendResult.queued > 0 && (
                <button type="button" className="btn-primary" onClick={() => void send(sendResult.campaignId)}>Resume queued</button>
              )}
              {failedDownload && failedDownload.length > 0 && (
                <button type="button" className="btn-ghost" onClick={() => downloadFailed()}>
                  Download failed addresses (CSV, {failedDownload.length})
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="card mt-6 space-y-4 p-4 sm:p-5" aria-label="Campaigns">
        <h2 className="text-xl font-bold">Campaigns — progress and report</h2>
        {campaigns.length === 0 && <p className="text-sm text-muted">No campaigns yet.</p>}
        {campaigns.map((c) => (
          <div key={c.id} className="rounded-lg border border-border p-3">
            <button type="button" className="w-full text-left" onClick={() => void openCampaign(c.id)}>
              <span className="font-medium">{c.subject}</span>
              <span className="block text-sm text-muted">{c.status} · sent {c.sent}/{c.total} · opened {c.opened} · clicked {c.clicked} · unsubscribed {c.unsubscribed} · {new Date(c.created_at).toLocaleString()}</span>
            </button>
            <p className="mt-1 text-xs text-muted">Auto-drain: {c.auto_drain ? (c.status === "done" ? "Done" : "On") : "Off"}</p>
            {c.auto_drain && c.status !== "done" && (
              <button type="button" className="btn-ghost mt-1 px-3 py-1 text-xs" onClick={() => void stopAutoDrain(c.id)}>Stop auto-drain</button>
            )}
          </div>
        ))}
        {detail && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted"><th className="py-2 pr-3">Email</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Opened</th><th className="py-2">Clicked</th></tr></thead>
              <tbody>
                {detail.recipients.map((r) => (
                  <tr key={r.email} className="border-t border-border">
                    <td className="py-2 pr-3 break-words">{r.email}</td>
                    <td className="py-2 pr-3">{r.status}{r.unsubscribed_at ? " (unsubscribed)" : ""}</td>
                    <td className="py-2 pr-3">{r.opened_at ? "Yes" : "—"}</td>
                    <td className="py-2">{r.clicked_at ? "Yes" : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
