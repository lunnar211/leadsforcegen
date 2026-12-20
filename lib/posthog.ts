// Privacy-safe PostHog (product analytics) — env-gated, pageview only.
// No autocapture, no session recording, no identify/PII, no query
// strings, no cookies/localStorage (in-memory id per page load), DNT
// respected, and nothing loads until the visitor accepts cookies.
// Uses PostHog's capture API directly (no SDK weight/tracking extras).
export interface PosthogConfig { key: string; host: string }
export function posthogConfig(env: Record<string, string | undefined> = process.env): PosthogConfig | null {
  const key = env.NEXT_PUBLIC_POSTHOG_KEY?.trim() ?? "";
  if (!key) return null;
  const raw = (env.NEXT_PUBLIC_POSTHOG_HOST?.trim() || "https://us.i.posthog.com").replace(/\/+$/, "");
  let host: string;
  try { const u = new URL(raw); if (u.protocol !== "https:") return null; host = u.origin; }
  catch { return null; }
  return { key, host };
}
/** Pathname only — query/hash (tokens, emails) never leave the browser. */
export function pageviewPath(pathname: string): string {
  const p = pathname.split(/[?#]/)[0] || "/";
  return p.startsWith("/") ? p.slice(0, 200) : "/";
}
export function shouldTrack(opts: { consented: boolean; doNotTrack: string | null }): boolean {
  return opts.consented && opts.doNotTrack !== "1" && opts.doNotTrack !== "yes";
}
