import { NextResponse } from "next/server";
import { type Lead } from "@/lib/types";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { consumeQuota, getAuthUser, getUsage, quotaConfigured, recordSearch } from "@/lib/quota";
import { normalizeNiche, searchEverywhere, type EngineResult } from "@/lib/engine/search";
import { geminiGenerate, generateAiLeads, groqGenerate } from "@/lib/engine/ai-providers";
import { filterBlocked, getBlocklist } from "@/lib/engine/blocklist";
import { cacheGet, cacheSet } from "@/lib/cache";

export const maxDuration = 60;

// One wording for every quota rejection (the sweep found two variants).
function quotaExceededMsg(limit: number, plan: string): string {
  return `Daily limit reached (${limit} leads on the ${plan} plan). Upgrade to Pro for more.`;
}


const LEAD_SCHEMA_HINT = "Return JSON: {\"leads\":[{company,industry,location,size,website,description,score}]}";

function mapAiLeads(raw: Record<string, unknown>[], body: Record<string, string>, count = 10): Lead[] {
  return raw.slice(0, count).map((l) => ({
    company: String(l.company || "Unknown company"),
    industry: String(l.industry || body.industry || ""),
    location: String(l.location || body.location || ""),
    size: String(l.size || body.size || ""),
    website: String(l.website || ""),
    description: String(l.description || ""),
    score: Math.max(0, Math.min(100, Number(l.score) || 70)),
  }));
}

// AI leads through the ordered provider chain (Groq -> Gemini ->
// OpenRouter, see lib/engine/ai-providers). Same honesty rules for all
// three: company-level prospects only, never invented personal
// contacts. With no OPENROUTER_API_KEY set, the OpenRouter step
// returns null and the chain behaves exactly as it did before
// OpenRouter existed.
async function aiLeads(body: Record<string, string>, count = 10): Promise<{ leads: Lead[]; source: string } | null> {
  const gen = await generateAiLeads(
    `You generate company-level B2B prospect ideas as JSON. Never invent personal phone numbers or personal email addresses of real people. Only return company/business names, industry, location, approximate size, a plausible public website domain placeholder if unknown, a short description, and a fit score 0-100. ${LEAD_SCHEMA_HINT}\nGenerate ${count} company prospects. Lead type: ${body.leadType || "B2B companies"}. Industry: ${body.industry || "Any"}. Location: ${body.location || "Any"}. Company size: ${body.size || "Any"}. Keywords: ${body.keywords || "none"}.`,
    12000,
    (text) => {
      try {
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed.leads)) return null;
        return mapAiLeads(parsed.leads, body, count);
      } catch {
        return null;
      }
    },
  );
  if (!gen) return null;
  return { leads: gen.result, source: gen.provider };
}

// AI FILTER (Gemini first, Groq as backup): re-checks AI-GENERATED leads
// for relevance to the search. It may only DROP or RE-SCORE leads — never
// add companies and never add contact details. Engine (real, published)
// leads are never filtered. Any failure returns the leads unchanged.
async function aiFilter(leads: Lead[], niche: string, location: string): Promise<{ leads: Lead[]; by: string | null }> {
  if (!leads.length) return { leads, by: null };
  const list = leads.map((l) => ({ company: l.company, industry: l.industry, location: l.location, description: l.description }));
  const prompt = `You are a strict relevance filter for B2B lead lists. The user searched for: industry "${niche}", location "${location}". For each company below, decide if it plausibly matches that industry and location. Return JSON: {"verdicts":[{"company": string, "keep": boolean, "score": number 0-100}]}. Rules: keep=false for companies that clearly do not match the industry or are generic/fictional-sounding placeholders; never invent new companies; judge ONLY from the data given.\nCompanies: ${JSON.stringify(list)}`;
  const providers: { name: string; run: (p: string, t: number) => Promise<string | null> }[] = [
    { name: "gemini", run: geminiGenerate },
    { name: "groq", run: groqGenerate },
  ];
  for (const p of providers) {
    const text = await p.run(prompt, 10000);
    if (!text) continue;
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.verdicts)) continue;
      const verdict = new Map<string, { keep: boolean; score: number }>();
      for (const v of parsed.verdicts as Record<string, unknown>[]) {
        verdict.set(String(v.company || "").toLowerCase(), { keep: Boolean(v.keep), score: Math.max(0, Math.min(100, Number(v.score) || 0)) });
      }
      // Non-destructive guard (2026-12-17): a filter verdict that
      // would delete over half the list is a malfunction, not
      // quality control — keep everything (re-score only).
      const wouldKeep = leads.filter((l) => verdict.get(l.company.toLowerCase())?.keep !== false);
      const kept = (wouldKeep.length >= Math.ceil(leads.length / 2) ? wouldKeep : leads)
        .map((l) => {
          const v = verdict.get(l.company.toLowerCase());
          return v && v.score > 0 ? { ...l, score: v.score } : l;
        })
        .sort((a, b) => b.score - a.score);
      return { leads: kept, by: p.name };
    } catch { /* try the next provider */ }
  }
  return { leads, by: null };
}

export async function POST(req: Request) {
  try {
    return await handlePost(req);
  } catch {
    // Last-resort guard: an unexpected server problem must still answer
    // with JSON the client can show — never a dropped connection.
    return NextResponse.json({ ok: false, error: "Search hit a server problem. Please try again." }, { status: 500 });
  }
}

async function handlePost(req: Request) {
  // WALL CLOCK (2026-10-25): function-entry timestamp, threaded into
  // the engine so every deadline counts the cold start. See the engine
  // header comment — this is what stops the 60s serverless kill.
  const t0 = Date.now();
  if (!(await rateLimit(`ai-leads:${clientIp(req)}`, 20, 60_000))) {
    return NextResponse.json({ ok: false, error: "Rate limit exceeded. Try again in a minute." }, { status: 429 });
  }
  // Malformed JSON is a client error, not an empty search: the old
  // catch-all silently treated `{invalid json` as "no input" and
  // returned a 200 honest-empty (sweep finding S3).
  let body: Record<string, string>;
  try {
    const parsed = await req.json();
    body = {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === "string") body[k] = v;
      }
    }
  } catch {
    return NextResponse.json({ ok: false, error: "Request body must be valid JSON." }, { status: 400 });
  }

  // Server-side quota (active when Supabase is configured): the caller's
  // plan and daily limit come from Postgres, never from the client.
  let quotaUser: { id: string; remaining: number; plan: string } | null = null;
  if (quotaConfigured()) {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json({ ok: false, error: "Sign in to search for leads." }, { status: 401 });
    }
    const usage = await getUsage(user.id);
    if (!usage) return NextResponse.json({ ok: false, error: "Could not check your quota." }, { status: 502 });
    if (usage.remaining <= 0) {
      return NextResponse.json(
        { ok: false, code: "QUOTA_EXCEEDED", error: quotaExceededMsg(usage.limit, usage.plan) },
        { status: 429 },
      );
    }
    quotaUser = { id: user.id, remaining: usage.remaining, plan: usage.plan };
  }

  // Source order: (1) Search Everywhere engine — real businesses from
  // public sources with published contacts; (2) Groq AI prospects;
  // (3) Gemini AI prospects; (4) OpenRouter AI prospects. AI prospects are relevance-filtered by the
  // other AI. If no real source produces leads the answer is an honest
  // empty result — never demo/sample data dressed up as results (that
  // fallback was removed 2026-10-23, once the stored database went live).
  const niche = String(body.industry || body.leadType || "");
  const where = String(body.location || "");
  // Server-side empty-input validation (sweep finding B1): the dashboard
  // blocks blank searches client-side, but the API answered them with a
  // 200 honest-empty. Blank industry or location is a 400 now.
  if (!niche.trim() || !where.trim()) {
    return NextResponse.json(
      { ok: false, error: "Tell us what you're looking for and where — industry and location are both required." },
      { status: 400 },
    );
  }
  // Unsubscribe blocklist, fetched once per request and applied to every
  // result below (engine, cached, and AI) BEFORE quota is consumed, so a
  // blocked business never costs the searcher a credit.
  const blocklist = await getBlocklist();
  const want = quotaUser ? quotaUser.remaining : 10;
  // Whole-search cache (6h): the same niche+city search is the most
  // common repeat request — a hit answers in well under a second instead
  // of re-running the map query and website crawl. Quota still applies.
  // Per-search result size: Pro pulls big batches (up to 500) straight
  // from the stored database; Free stays small. Daily Pro volume is
  // effectively unlimited (fair-use ceiling in lib/types).
  const perSearchCap = quotaUser?.plan === "pro" ? 500 : 30;
  // Honoured requested count (2026-12-17 deep search): the UI sends
  // `count` (10-300); it was previously ignored, so a 200-300 lead
  // request silently ran at whatever the quota remainder was and
  // thin sources returned ~10 with no explanation.
  const requestedRaw = Number(body.count);
  const requested = Number.isFinite(requestedRaw) && requestedRaw > 0
    ? Math.min(500, Math.floor(requestedRaw))
    : perSearchCap;
  const limitWanted = Math.min(requested, want, perSearchCap);
  // Cache version bumped v7 -> v8 (2026-11-08): v7 entries predate the
  // country-box search, so exact queries (e.g. software/UAE) kept
  // serving the old 20 km desert-center empty result until expiry.
  const searchKey = `search:v13:${normalizeNiche(niche)}|${where.toLowerCase().trim()}|${limitWanted}`;
  let engine = await cacheGet<EngineResult>(searchKey, 6 * 3600_000);
  const fromCache = Boolean(engine);
  if (!engine) {
    try { console.log(`[lfg-timing] route pre-work ${Date.now() - t0}ms`); } catch { /* never break a search */ }
    engine = await searchEverywhere(niche, where, limitWanted, t0);
    try { console.log(`[lfg-timing] route engine done ${Date.now() - t0}ms leads=${engine.leads.length}`); } catch { /* never break a search */ }
    if (engine.leads.length > 0) void cacheSet(searchKey, engine);
  }
  // Filtering at response time (not at cache time) so a cached result can
  // never resurrect a business that unsubscribed after it was cached.
  engine = { ...engine, leads: filterBlocked(engine.leads, blocklist) };
  if (engine.leads.length > 0) {
    const withEmail = engine.leads.filter((l) => l.email).length;
    const withPhone = engine.leads.filter((l) => l.phone).length;
    // Interpretation line built at RESPONSE time from the request's raw
    // niche (sweep finding B2): a cached hit previously lost the
    // "Showing X for Y" prefix because it reused the first search's
    // resolution. Now "DANTIST" and "car owners" both show what they
    // were searched as, fresh or cached.
    const searched = engine.resolvedNiche || normalizeNiche(niche);
    const prefix = searched !== niche ? `Showing ${searched} for "${niche}": ` : "";
    let note = `${prefix}Found ${engine.leads.length} real businesses from public business listings (Overture Maps + OpenStreetMap) and their own websites${fromCache ? " (served from the results cache, refreshed every few hours)" : `, ${engine.pagesRead} pages read`}${engine.aiFiltered ? `, AI originality check removed ${engine.aiFiltered} off-topic listing${engine.aiFiltered === 1 ? "" : "s"}` : ""}. Contact coverage: ${withEmail}/${engine.leads.length} publish an email, ${withPhone}/${engine.leads.length} publish a phone — businesses that don't publish contacts still show their website and listing source. Verify before outreach.`;
    // Country/state searches used to show only this "Found N" note even
    // when the N leads came from around the country's center point
    // (USA → Kansas), because the guidance sentence lived only in the
    // empty branch. Append it whenever the location is broad — but a
    // country-wide result did NOT come from around a center point, so
    // it gets its own wording (2026-11-08).
    if (engine.leads.length < requested) {
      note += ` You asked for ${requested}; ${engine.leads.length} verified public listings were found after deep search (stored database, OpenStreetMap city legs, and official search APIs). A bigger city or broader industry usually fills more.`;
    }
    if (engine.broadLocation) {
      note += engine.countryWide
        ? ` "${where}" is a whole country, state or region — these results come from across it. Search a city inside it for businesses near you.`
        : ` "${where}" looks like a whole country, state or region — these results are around its center point. Search a city inside it instead (for example New York, Los Angeles or Chicago for the USA, or London for the UK) for businesses near you.`;
    }
    if (quotaUser) {
      const consumed = await consumeQuota(quotaUser.id, engine.leads.length);
      if (!consumed) {
        const u2 = await getUsage(quotaUser.id);
        return NextResponse.json(
          { ok: false, code: "QUOTA_EXCEEDED", error: u2 ? quotaExceededMsg(u2.limit, u2.plan) : "Daily limit reached. Upgrade to Pro for more." },
          { status: 429 },
        );
      }
      await recordSearch(quotaUser.id, niche, where, String(body.keywords || ""), engine.leads);
      const usage = await getUsage(quotaUser.id);
      return NextResponse.json({ ok: true, leads: engine.leads, source: "search-everywhere", note, usage: { configured: true, ...usage } });
    }
    return NextResponse.json({ leads: engine.leads, source: "search-everywhere", note });
  }

  // AI chain: Groq first, Gemini second, OpenRouter third. AI leads
  // then go through the AI filter (Gemini, Groq backup) which drops
  // off-topic results and re-scores the rest — it never adds data.
  // WALL CLOCK (2026-10-25): this chain's worst case is 44s (Groq 12s
  // + Gemini 12s + filter up to 20s). The OpenRouter step shares the
  // same 44s race budget below (it runs only on the time left after
  // Groq and Gemini fail, and the race cap itself is unchanged), so
  // the 60s serverless limit still holds — a slow chain still falls
  // through to the honest-empty result instead of a killed request.
  // A fast honest answer always beats a killed request.
  const aiBudget = 44_000 - (Date.now() - t0);
  let aiResult: { leads: Lead[]; source: string; note: string } | null = null;
  if (aiBudget > 3000) {
    try {
      aiResult = await Promise.race([
        (async () => {
          const gen = await aiLeads(body, Math.min(limitWanted, 30));
          if (!gen) return null;
          const ai = gen.leads;
          const aiSource = gen.source;
          const filtered = await aiFilter(ai, niche, where);
          return {
            leads: filterBlocked(filtered.leads, blocklist),
            source: filtered.by ? `${aiSource}+${filtered.by}-filter` : aiSource,
            note: `AI-generated company prospects (${aiSource}${filtered.by ? `, relevance-filtered by ${filtered.by}` : ""}). Verify every lead before outreach — do not treat AI output as verified contact data.`,
          };
        })(),
        new Promise<null>((_, rej) => setTimeout(() => rej(new Error("ai budget")), aiBudget)),
      ]);
    } catch {
      aiResult = null;
    }
  }
  let leads: Lead[];
  let source: string;
  let note: string;
  if (aiResult) {
    ({ leads, source, note } = aiResult);
  } else {
    leads = [];
    source = "none";
    const searchedEmpty = engine.resolvedNiche || normalizeNiche(niche);
    note = engine.nicheMapped === false
      // Unmapped niche: say so plainly instead of implying the place
      // is uncovered (2026-11-08: "software engineers" in Dubai
      // showed the covered-city advice even though Dubai is covered
      // — the niche was unmapped). Checked before broadLocation so a
      // country search for an unmapped niche gets this, not the
      // coverage message below.
      ? `No businesses matched "${niche}" in "${where}" yet — we searched the stored database and live OpenStreetMap listings worldwide. Try a broader industry instead, for example software, restaurants, dentists, or just "businesses" for every kind of business in the area.`
      : engine.broadLocation
        // Country with no stored results: say what the coverage is —
        // never the old "20 km search around its center" line, which
        // was false twice over (a country has no 20 km search, and
        // the stored DB is searched by country box now).
        ? `"${where}" is a whole country, state or region and no listings matched there yet. Try a city inside "${where}" instead — city searches work worldwide — or a broader industry such as "businesses".`
        : `No real businesses found for "${niche}"${searchedEmpty !== niche ? ` (searched as "${searchedEmpty}")` : ""} in "${where}" yet. We searched the stored database (UAE, Nepal, New York, Seattle, Karachi, Dhaka, London, Toronto) plus live OpenStreetMap listings, which cover every country. Try a bigger city nearby, a broader industry, or "businesses" for all business types.`;
  }

  if (leads.length === 0) {
    // Honest empty result: no quota consumed, no demo data.
    if (quotaUser) {
      await recordSearch(quotaUser.id, niche, where, String(body.keywords || ""), []);
      const usage = await getUsage(quotaUser.id);
      return NextResponse.json({ ok: true, leads: [], source, note, usage: { configured: true, ...usage } });
    }
    return NextResponse.json({ leads: [], source, note });
  }

  if (quotaUser) {
    leads = leads.slice(0, quotaUser.remaining);
    const consumed = await consumeQuota(quotaUser.id, leads.length);
    if (!consumed) {
      const u2 = await getUsage(quotaUser.id);
      return NextResponse.json(
        { ok: false, code: "QUOTA_EXCEEDED", error: u2 ? quotaExceededMsg(u2.limit, u2.plan) : "Daily limit reached. Upgrade to Pro for more." },
        { status: 429 },
      );
    }
    await recordSearch(quotaUser.id, niche, where, String(body.keywords || ""), leads);
    const usage = await getUsage(quotaUser.id);
    return NextResponse.json({ ok: true, leads, source, note, usage: { configured: true, ...usage } });
  }
  return NextResponse.json({ leads, source, note });
}
