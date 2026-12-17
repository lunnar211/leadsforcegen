// Verified-original-email gate (2026-12-17, owner rule): temp /
// disposable addresses can never use the product, and password
// accounts must prove they own the inbox (email confirmation) before
// any API serves them. Google OAuth accounts are verified by Google.
// Pure logic — the disposable-domain list itself stays server-only in
// lib/auth/disposable.ts; callers pass its verdict in.
export type EmailGateInput = {
  email?: string | null;
  emailConfirmedAt?: string | null;
  provider?: string | null;
  disposable: boolean;
};

export type EmailGateReason = "ok" | "no-email" | "disposable" | "unverified";

export function emailGateReason(input: EmailGateInput): EmailGateReason {
  if (!input.email) return "no-email";
  if (input.disposable) return "disposable";
  if (input.provider === "google") return "ok";
  if (!input.emailConfirmedAt) return "unverified";
  return "ok";
}

export function emailGateMessage(reason: EmailGateReason): string {
  switch (reason) {
    case "disposable":
      return "Temporary or disposable email addresses can't be used. Please use your original personal or work email.";
    case "unverified":
      return "Please verify your email first — open the confirmation link we sent to your inbox, then log in.";
    case "no-email":
      return "A verified email address is required.";
    default:
      return "";
  }
}
