import "server-only";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { FREE_DAILY_LEAD_LIMIT, PRO_DAILY_LEAD_LIMIT } from "@/lib/types";
import { isDisposableEmail } from "@/lib/auth/disposable";
import { emailGateReason } from "@/lib/auth/emailGate";

// Server-side plan + quota. The client only DISPLAYS what these helpers
// return; limits are enforced here and in Postgres (consume_daily_quota).
export function quotaConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

// TIMEOUT (2026-10-25): supabase-js sets NO fetch timeout, so it was
// the only unbounded network call in the search path — every other
// call (safeFetch 5s, CSE 6s, Groq 12s, Gemini 10s, MX 3s) is capped.
// A hung Supabase query could run until Vercel killed the request,
// past every engine deadline (deadlines only fire BETWEEN awaited
// calls). Bound every Supabase fetch at 8s: a timed-out query fails
// closed (all callers already treat Supabase errors as empty) instead
// of hanging the search.
export const supabaseFetch: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(8_000);
  const anyFn = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }).any;
  const signal = init?.signal && anyFn ? anyFn([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
};

function anonClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  return createClient(url, anon, { auth: { persistSession: false }, global: { fetch: supabaseFetch } });
}

export function serviceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false }, global: { fetch: supabaseFetch } });
}

/** Resolve the signed-in user from the request's Bearer token, or null. */
export async function getAuthUser(req: Request): Promise<User | null> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const client = anonClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;
  // Verified-original-email gate: disposable/temp accounts and
  // unconfirmed password accounts get no API access at all, even if
  // a session somehow exists (direct Supabase sign-in bypasses the
  // login page, never this check).
  const reason = emailGateReason({
    email: data.user.email,
    emailConfirmedAt: data.user.email_confirmed_at,
    provider: (data.user.app_metadata?.provider as string) || null,
    disposable: data.user.email ? isDisposableEmail(data.user.email) : false,
  });
  if (reason === "disposable") {
    // Auto-ban (2026-12-24 owner rule): an existing account on a
    // fake/temp domain (e.g. test.com, testmail.com — created
    // before those domains were blocklisted) is banned the first
    // time it touches the API, so it shows as banned in admin
    // instead of lingering as a normal free user. Only flips
    // is_active true -> false; real providers are never on the
    // blocklist, so a real account can never hit this.
    const admin = serviceClient();
    if (admin) {
      await admin
        .from("profiles")
        .update({ is_active: false })
        .eq("id", data.user.id)
        .eq("is_active", true);
    }
    return null;
  }
  if (reason !== "ok") return null;
  // Banned/deactivated accounts get no API access (admin Ban must bite).
  const admin = serviceClient();
  if (admin) {
    const { data: profile } = await admin.from("profiles").select("is_active").eq("id", data.user.id).maybeSingle();
    if (profile && profile.is_active === false) return null;
  }
  return data.user;
}

export function planLimit(plan: string): number {
  return plan === "pro" ? PRO_DAILY_LEAD_LIMIT : FREE_DAILY_LEAD_LIMIT;
}

export type UsageInfo = { plan: string; used: number; limit: number; remaining: number };

/** Read today's usage for a user (service role — server routes only). */
export async function getUsage(userId: string): Promise<UsageInfo | null> {
  const admin = serviceClient();
  if (!admin) return null;
  const { data: profile } = await admin.from("profiles").select("plan").eq("id", userId).single();
  let plan = (profile?.plan as string) || "free";
  // Pro expiry: when a subscription period exists and has ended, the
  // plan falls back to free (1 paid month is not lifetime Pro).
  if (plan === "pro") {
    const { data: subRow } = await admin.from("subscriptions")
      .select("current_period_end").eq("user_id", userId)
      .order("current_period_end", { ascending: false }).limit(1).maybeSingle();
    const end = subRow?.current_period_end ? Date.parse(subRow.current_period_end as string) : NaN;
    if (Number.isFinite(end) && end < Date.now()) plan = "free";
  }
  const today = new Date().toISOString().slice(0, 10);
  const { data: usage } = await admin
    .from("daily_usage")
    .select("used")
    .eq("user_id", userId)
    .eq("day", today)
    .maybeSingle();
  const used = Number(usage?.used || 0);
  const limit = planLimit(plan);
  return { plan, used, limit, remaining: Math.max(0, limit - used) };
}

/** Atomically consume quota in Postgres. Returns false when over limit.
 *  Fail-open ONLY while the schema has not been applied yet (RPC missing):
 *  search must keep working on day one; enforcement hardens automatically
 *  once supabase/schema.sql is run. A genuine over-limit returns false. */
export async function consumeQuota(userId: string, amount: number): Promise<boolean> {
  const info = await getUsage(userId);
  if (!info) return false;
  if (amount <= 0) return true;
  const admin = serviceClient();
  if (!admin) return false;
  const { data, error } = await admin.rpc("consume_daily_quota", {
    p_user: userId,
    p_amount: amount,
    p_limit: info.limit,
  });
  if (error) {
    console.warn("[quota] consume_daily_quota unavailable (schema not applied yet?) — allowing request");
    return true;
  }
  return data === true;
}

/** Record a completed search + its leads server-side (service role).
 *  The dashboard used to insert these from the browser; RLS silently
 *  rejected those inserts, so admin showed Searches=0/Leads=0 while
 *  quota (daily_usage) worked. Best-effort: never fail a search. */
export async function recordSearch(
  userId: string,
  industry: string,
  location: string,
  keywords: string,
  leads: { company?: string; industry?: string; location?: string; size?: string; website?: string; description?: string; score?: number }[],
): Promise<void> {
  try {
    const admin = serviceClient();
    if (!admin) return;
    await admin.from("searches").insert({ user_id: userId, industry, location, keywords, result_count: leads.length });
    if (leads.length) {
      await admin.from("leads").insert(leads.map((l) => ({
        user_id: userId, company: l.company || null, industry: l.industry || industry,
        location: l.location || location, size: l.size || null, website: l.website || null,
        description: l.description || null, score: typeof l.score === "number" ? l.score : null,
      })));
    }
  } catch { /* recording must never break search */ }
}
