import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { searchEverywhere } from "@/lib/engine/search";
import { filterBlocked, getBlocklist } from "@/lib/engine/blocklist";

export const maxDuration = 60;

// Internal service endpoint for My AI Hub chat/agent leads
// (build leads-artifacts1 on the My AI Hub side).
//
// Auth: header x-myaihub-secret must equal env MYAIHUB_LEADS_SECRET
// (timing-safe compare). 503 when the env var is unset, 401 when the
// header is missing/wrong. The owner pastes the same secret value in
// both Vercel projects himself (LEADSFORCEGEN_SERVICE_SECRET in
// My AI Hub, MYAIHUB_LEADS_SECRET here) — never in chat or code.
//
// Owner service call: no user quota is consumed. Real listings only —
// the Search Everywhere engine over public business data, with the
// unsubscribe blocklist applied. There is deliberately NO
// AI-generated fallback here: an empty result stays honestly empty,
// and contacts are only ever what the business itself published.

function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  // timingSafeEqual needs equal lengths; compare against itself on a
  // length mismatch so the timing does not leak the expected length.
  if (a.length !== b.length) {
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const expected = (process.env.MYAIHUB_LEADS_SECRET ?? "").trim();
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: "Internal leads service is not configured." },
      { status: 503 },
    );
  }
  if (!secretMatches(req.headers.get("x-myaihub-secret"), expected)) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!(await rateLimit(`internal-leads:${clientIp(req)}`, 30, 60_000))) {
    return NextResponse.json(
      { ok: false, error: "Rate limit exceeded. Try again in a minute." },
      { status: 429 },
    );
  }

  let body: { industry?: unknown; location?: unknown; limit?: unknown };
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("bad body");
    body = parsed as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Request body must be valid JSON." }, { status: 400 });
  }
  const industry = typeof body.industry === "string" ? body.industry.trim().slice(0, 120) : "";
  const location = typeof body.location === "string" ? body.location.trim().slice(0, 120) : "";
  if (!industry || !location) {
    return NextResponse.json(
      { ok: false, error: "industry and location are both required." },
      { status: 400 },
    );
  }
  const limitRaw = Number(body.limit);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(300, Math.floor(limitRaw))) : 20;

  try {
    const t0 = Date.now();
    const [engine, blocklist] = await Promise.all([
      searchEverywhere(industry, location, limit, t0),
      getBlocklist(),
    ]);
    const leads = filterBlocked(engine.leads, blocklist)
      .slice(0, limit)
      .map((l) => ({
        company: l.company,
        industry: l.industry || industry,
        location: l.location || location,
        website: l.website || "",
        email: l.email || "",
        phone: l.phone || "",
        address: l.address || "",
        source: l.sourceName || "LeadsForceGen",
        score: l.score,
        lat: l.lat,
        lon: l.lon,
        distKm: l.distKm,
      }));
    return NextResponse.json({ ok: true, leads, source: "leadsforcegen" });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Lead search hit a server problem. Please try again." },
      { status: 500 },
    );
  }
}
