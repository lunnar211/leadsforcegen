import { isFakeEmailDomain } from "./auth/fakeDomains.ts";

// Admin headline counts must describe REAL users. Banned accounts on
// fake/reserved domains (testmail.com probes etc.) stay in the DB for
// audit but are excluded from total/pro/free/new counts; they are
// reported separately as fakeBanned. A Pro account with no captured
// payment and no active subscription was granted manually (owner
// toggle / test) — labelled proManual so 0 revenue + Pro users is
// explained, not a recording bug.
export type ProfileRow = { id: string; email: string | null; plan: string; role?: string; is_active: boolean; created_at: string };

export function isFakeAccount(email: string | null | undefined): boolean {
  const domain = (email || "").split("@")[1] || "";
  return isFakeEmailDomain(domain);
}

export function computeAdminStats(
  profiles: ProfileRow[],
  capturedPaymentEmails: Set<string>,
  activeSubUserIds: Set<string>,
  weekAgoIso: string,
) {
  const real = profiles.filter((p) => !isFakeAccount(p.email));
  const fake = profiles.filter((p) => isFakeAccount(p.email));
  const pro = real.filter((p) => p.plan === "pro");
  const proManual = pro.filter(
    (p) => !activeSubUserIds.has(p.id) && !capturedPaymentEmails.has((p.email || "").toLowerCase()),
  ).length;
  return {
    users: real.length,
    pro: pro.length,
    free: real.length - pro.length,
    banned: real.filter((p) => !p.is_active).length,
    fakeBanned: fake.filter((p) => !p.is_active).length,
    fakeTotal: fake.length,
    new7d: real.filter((p) => p.created_at >= weekAgoIso).length,
    proManual,
    proPaid: pro.length - proManual,
  };
}
