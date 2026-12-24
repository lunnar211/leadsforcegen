import "server-only";
import { DISPOSABLE_DOMAINS_1 } from "./disposable-domains-1";
import { DISPOSABLE_DOMAINS_2 } from "./disposable-domains-2";
import { DISPOSABLE_DOMAINS_3 } from "./disposable-domains-3";
import { FAKE_EMAIL_DOMAINS, isFakeEmailDomain } from "./fakeDomains";

// Merged from 3 chunk files: a single 193 KB list broke Vercel deploys
// (deploy_vercel.py passes each file's base64 as ONE CLI argument,
// capped at ~128 KB). Each chunk is ~65 KB raw and deploys fine.
const DISPOSABLE_DOMAINS: ReadonlySet<string> = new Set([
  ...DISPOSABLE_DOMAINS_1,
  ...DISPOSABLE_DOMAINS_2,
  ...DISPOSABLE_DOMAINS_3,
  // Curated additions (2026-12-17): well-known temp-mail domains the
  // snapshot missed — tempmail.com itself was not listed.
  "tempmail.com", "tempmail.net", "tempmail.org", "tempemail.com",
  "temporarymail.com", "disposablemail.com", "throwawaymail.com",
  "fakeinbox.com", "mintemail.com", "mytemp.email", "tempinbox.com",
  "guerrillamailblock.com", "sharklasers.com", "grr.la", "pokemail.net",
  "spam4.me", "bccto.me", "getnada.com", "nada.email", "inboxkitten.com",
  "maildrop.cc", "harakirimail.com", "burnermail.io", "33mail.com",
  // Fake/reserved domains (2026-12-24): test.com / testmail.com
  // accounts reached the admin list because the snapshot never
  // listed them. See lib/auth/fakeDomains.ts.
  ...FAKE_EMAIL_DOMAINS,
]);

/**
 * True when the address sits on a disposable / temporary-mail domain.
 * Matches the domain itself AND any subdomain of a listed domain
 * (mail.foo.tempmail.com is disposable when tempmail.com is listed),
 * so bots can't dodge the block with a subdomain. Real providers
 * (gmail, outlook, yahoo, company domains) are never on the list.
 */
export function isDisposableEmail(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 0) return false;
  const domain = email.slice(at + 1).trim().toLowerCase();
  if (!domain || !domain.includes(".")) return false;
  if (isFakeEmailDomain(domain)) return true;
  // Walk up: sub.example.com -> example.com -> com (stop before bare TLD).
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    if (DISPOSABLE_DOMAINS.has(parts.slice(i).join("."))) return true;
  }
  return false;
}
