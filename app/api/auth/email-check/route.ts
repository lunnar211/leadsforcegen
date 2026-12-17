import { NextResponse } from "next/server";
import { isDisposableEmail } from "@/lib/auth/disposable";
import { clientIp, rateLimit } from "@/lib/rate-limit";

// UX pre-check for login/signup forms: is this a temp/disposable
// domain? Reveals nothing about whether an account exists. The real
// enforcement is server-side (signup route + lib/quota getAuthUser);
// this only lets the form explain the block before a password is typed.
export async function POST(req: Request) {
  const ip = clientIp(req);
  if (!(await rateLimit(`email-check:ip:${ip}`, 30, 3_600_000))) {
    return NextResponse.json({ error: "Too many checks. Try again later." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === "string" ? body.email.trim() : "";
  return NextResponse.json({ disposable: email ? isDisposableEmail(email) : false });
}
