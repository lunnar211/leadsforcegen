import "server-only";

// Gmail API OAuth sender (2026-12-17): the user connects THEIR OWN
// Google account with one button; mail sends as that user via the
// official Gmail API (gmail.send scope). No app password, no spoofed
// From — Google sets the From to the connected account. Refresh
// tokens live only in the encrypted email_settings blob (AES-256-GCM,
// see crypto.ts), never in the browser, code, or logs.
//
// Env (owner sets in Vercel, never chat):
//   GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET
//   GOOGLE_OAUTH_REDIRECT_URI (optional; default site + callback path)
// Until those exist the Connect button shows exact setup steps and
// the Brevo/platform/SMTP paths keep working.
//
// Google's real limits (shown honestly in the UI): consumer Gmail
// ~500 recipients/day; Google Workspace higher (~2,000/day). We cap
// at 500/day for every Gmail account and queue the overflow to the
// next day (auto-drain) — never split accounts to dodge the quota.

export const GMAIL_DAILY_CAP = 500;
export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const GOOGLE_CONTACTS_SCOPE = "https://www.googleapis.com/auth/contacts.readonly";

export function googleOAuthConfigured(): boolean {
  return Boolean(
    (process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim() &&
    (process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim(),
  );
}

export function googleRedirectUri(): string {
  const explicit = (process.env.GOOGLE_OAUTH_REDIRECT_URI || "").trim();
  if (explicit) return explicit;
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "https://leadsforcegen.vercel.app").replace(/\/$/, "");
  return `${base}/api/email/google/callback`;
}

export function googleAuthUrl(state: string, withContacts: boolean): string {
  const scopes = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    GMAIL_SEND_SCOPE,
    ...(withContacts ? [GOOGLE_CONTACTS_SCOPE] : []),
  ];
  const params = new URLSearchParams({
    client_id: (process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim(),
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    // Force the consent screen so Google always returns a refresh
    // token (it only issues one on first consent otherwise).
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function tokenRequest(body: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: (process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim(),
      client_secret: (process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim(),
      ...body,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(`Google token error ${res.status}: ${String(data.error_description || data.error || "unknown").slice(0, 160)}`);
  }
  return data;
}

export async function exchangeGoogleCode(code: string): Promise<{
  refreshToken: string;
  accessToken: string;
  email: string;
  scopes: string;
}> {
  const data = await tokenRequest({
    code,
    grant_type: "authorization_code",
    redirect_uri: googleRedirectUri(),
  });
  const accessToken = String(data.access_token || "");
  const refreshToken = String(data.refresh_token || "");
  if (!accessToken || !refreshToken) {
    throw new Error("Google did not return a refresh token — disconnect the app in your Google Account permissions and connect again.");
  }
  const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10000),
  });
  const info = (await infoRes.json().catch(() => ({}))) as { email?: string };
  const email = String(info.email || "").toLowerCase();
  if (!email) throw new Error("Could not read the connected Google account email.");
  return { refreshToken, accessToken, email, scopes: String(data.scope || "") };
}

export async function googleAccessToken(refreshToken: string): Promise<string> {
  const data = await tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" });
  const token = String(data.access_token || "");
  if (!token) throw new Error("Google session expired — reconnect your Google account in Bulk Email.");
  return token;
}

/** Import the connected user's OWN Google Contacts emails (only when
 *  they explicitly granted the contacts scope). People API, paged. */
export async function fetchGoogleContactEmails(refreshToken: string, max = 2000): Promise<string[]> {
  const accessToken = await googleAccessToken(refreshToken);
  const out = new Set<string>();
  let pageToken = "";
  while (out.size < max) {
    const params = new URLSearchParams({
      personFields: "emailAddresses",
      pageSize: "1000",
      ...(pageToken ? { pageToken } : {}),
    });
    const res = await fetch(`https://people.googleapis.com/v1/people/me/connections?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      throw new Error(`Google Contacts error ${res.status} — reconnect with the contacts option if you skipped it.`);
    }
    const data = (await res.json().catch(() => ({}))) as {
      connections?: { emailAddresses?: { value?: string }[] }[];
      nextPageToken?: string;
    };
    for (const c of data.connections || []) {
      for (const e of c.emailAddresses || []) {
        const v = String(e.value || "").toLowerCase().trim();
        if (v.includes("@")) out.add(v);
      }
    }
    pageToken = String(data.nextPageToken || "");
    if (!pageToken) break;
  }
  return [...out].slice(0, max);
}
