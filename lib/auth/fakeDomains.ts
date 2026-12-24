// Fake / reserved email domains (2026-12-24, owner rule): addresses
// like someone@test.com or someone@testmail.com showed up in the
// admin user list because the disposable-domain snapshot never
// listed them — they are not temp-mail services, they are simply
// fake. Nobody can own an inbox on a reserved domain, so these can
// never be a real user's original email. Pure logic (no server-only
// import) so tests can cover it directly; lib/auth/disposable.ts
// merges this list into the disposable blocklist, which is enforced
// at signup, at login (email-check) and on every API call
// (lib/quota getAuthUser, which also auto-bans existing matches).
export const FAKE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  // The two domains seen in admin, plus their siblings.
  "test.com",
  "testmail.com",
  "test.org",
  "test.net",
  // RFC 2606 / 6761 reserved example domains — never deliverable.
  "example.com",
  "example.org",
  "example.net",
  // Well-known temp-mail domains the snapshot missed.
  "throwaway.email",
  "disposable.email",
  "tempmail.io",
  "temp-mail.io",
  "fakemail.com",
  "fake-mail.com",
  "spamgourmet.com",
]);

// Reserved TLDs (RFC 2606): .test, .example, .invalid, .localhost
// can never receive mail, whatever the label before them is.
const RESERVED_TLDS = [".test", ".example", ".invalid", ".localhost"];

/** True when a bare domain (no @) is fake/reserved, incl. subdomains. */
export function isFakeEmailDomain(domain: string): boolean {
  const d = domain.trim().toLowerCase().replace(/\.$/, "");
  if (!d || !d.includes(".")) return false;
  if (RESERVED_TLDS.some((tld) => d.endsWith(tld))) return true;
  const parts = d.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    if (FAKE_EMAIL_DOMAINS.has(parts.slice(i).join("."))) return true;
  }
  return false;
}
