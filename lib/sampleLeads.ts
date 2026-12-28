import "server-only";
import { cacheLife } from "next/cache";
import { queryPlaces, type PlaceRow } from "@/lib/engine/placesDb";
import { dedupeByName, isPlausibleSampleRow } from "@/lib/sampleGuard";
import { leadScore } from "@/lib/engine/scoring";

// Guest-visible product proof (homepage sample table).
//
// Real rows from the stored `places` table, fetched server-side at
// build/revalidation time through the existing service-role path — the
// service key never reaches the client, and guests can never run a live
// search from this data (it is a fixed, labelled sample, not a query
// endpoint). Cached for a day (`use cache` + `cacheLife("days")`,
// the Cache Components pattern for this Next.js 16.4 app).
//
// When the database is unreachable (no env vars at local build time,
// outage, empty result) the function fails open to the three rows
// verified against the live database on 2026-10-23, labelled as such —
// never invented rows. The Kathmandu tab is omitted entirely when its
// query returns nothing, rather than shown with made-up data.

export type SampleLeadRow = {
  name: string;
  meta: string;
  contact: string;
  contactKind: "phone" | "email" | "website";
  // Published phone/email shown separately (28 Dec 2026 health check:
  // rows counted "6 with email" but only the phone was rendered, so
  // visitors saw a score-100 lead with no email anywhere).
  phone: string;
  email: string;
  hasPhone: boolean;
  hasEmail: boolean;
  website: string;
  score: number;
  source: string;
};

export type SampleTab = {
  id: string;
  label: string;
  live: boolean;
  rows: SampleLeadRow[];
};

function domainOf(url: string): string {
  return url
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split("/")[0]
    .toLowerCase();
}

function prettyCategory(category: string | null): string {
  if (!category) return "Business";
  return category
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// Score from stored fields only, using the same components the search
// engine uses (lib/engine/search.ts): published phone, email, website,
// domain match, socials, and listing-source confidence. Live checks
// the engine also applies (website reachability, distance, hours) are
// not available from stored rows, so a sample score can sit slightly
// below the same lead's live-search score — the dashboard explainer
// ("Score = published phone + email + website + source quality") is
// exactly what is computed here.
function scoreFromStored(p: PlaceRow): number {
  return leadScore({
    address: Boolean(p.address),
    phone: Boolean(p.phone),
    email: Boolean(p.email),
    website: Boolean(p.website),
    emailDomainMatch: Boolean(
      p.email && p.website && p.email.toLowerCase().endsWith(`@${domainOf(p.website)}`),
    ),
    socials: Boolean(p.socials?.length),
    confidence: p.confidence ?? undefined,
  });
}

function toRow(p: PlaceRow, city: string): SampleLeadRow {
  const website = p.website
    ? p.website.startsWith("http")
      ? p.website
      : `https://${p.website}`
    : "";
  const contact = p.phone
    ? { text: p.phone, kind: "phone" as const }
    : p.email
      ? { text: p.email, kind: "email" as const }
      : { text: website ? domainOf(website) : p.name, kind: "website" as const };
  return {
    name: p.name,
    meta: `${prettyCategory(p.category)} · ${p.locality || city}`,
    contact: contact.text,
    contactKind: contact.kind,
    phone: p.phone || "",
    email: p.email || "",
    hasPhone: Boolean(p.phone),
    hasEmail: Boolean(p.email),
    website,
    score: scoreFromStored(p),
    source: website ? "business website · Overture Maps" : "Overture Maps",
  };
}

// Rows verified against the live database on 2026-10-23 (previously the
// homepage mock). Shown only when the live query returns nothing.
const FALLBACK_DUBAI_DENTISTS: SampleLeadRow[] = [
  {
    name: "Dr. Michael's Dental Clinic",
    meta: "Dental Clinic · Dubai",
    contact: "+971 4 330 0441",
    contactKind: "phone",
    phone: "+971 4 330 0441",
    email: "",
    hasPhone: true,
    hasEmail: true,
    website: "",
    score: 80,
    source: "Overture Maps",
  },
  {
    name: "Same Day Dental Implants",
    meta: "Dental Clinic · Dubai",
    contact: "info@samedayme.com",
    contactKind: "email",
    phone: "",
    email: "info@samedayme.com",
    hasPhone: true,
    hasEmail: true,
    website: "",
    score: 80,
    source: "business website · Overture Maps",
  },
  {
    name: "Oris Dental Centre",
    meta: "Dental Clinic · Dubai",
    contact: "orisdentalcentre.com",
    contactKind: "website",
    phone: "",
    email: "",
    hasPhone: true,
    hasEmail: false,
    website: "https://orisdentalcentre.com",
    score: 55,
    source: "business website · Overture Maps",
  },
];

// City centres for the live-search cities, used by the SEO preview
// tables (getPreviewLeads below). Well-known city centres; the 20 km
// radius matches the homepage sample query.
const CITY_CENTERS: Record<string, { lat: number; lon: number; name: string }> = {
  dubai: { lat: 25.2048, lon: 55.2708, name: "Dubai" },
  kathmandu: { lat: 27.7172, lon: 85.324, name: "Kathmandu" },
  "new-york": { lat: 40.7128, lon: -74.006, name: "New York" },
  seattle: { lat: 47.6062, lon: -122.3321, name: "Seattle" },
  dhaka: { lat: 23.8103, lon: 90.4125, name: "Dhaka" },
  karachi: { lat: 24.8607, lon: 67.0011, name: "Karachi" },
  london: { lat: 51.5074, lon: -0.1278, name: "London" },
  toronto: { lat: 43.6532, lon: -79.3832, name: "Toronto" },
};

// Preview rows for one SEO city x niche page: real businesses from the
// stored `places` table, same scoring as the homepage sample. Fails open
// to [] — the page simply shows no preview table, never invented rows.
// Cached for a day, same as getSampleLeads.
// Renamed 27 Dec 2026: London/Toronto centres were added after their
// empty previews had been cached for a day; a new function identity
// busts that stale empty cache entry. Renamed again 28 Dec 2026 (V3):
// the day-long cache still held pre-scoring-fix rows (score 100 with
// no email shown) and rows without the new phone/email fields.
export async function getPreviewLeadsV3(
  citySlug: string,
  nicheCanonical: string,
  limit = 10,
): Promise<SampleLeadRow[]> {
  "use cache";
  cacheLife("days");

  const center = CITY_CENTERS[citySlug];
  if (!center) return [];
  try {
    const rows = await queryPlaces(
      nicheCanonical,
      [nicheCanonical],
      center.lat,
      center.lon,
      20,
      limit,
    ).catch(() => []);
    return dedupeByName(
      rows.filter((p) => isPlausibleSampleRow(p, nicheCanonical)),
    )
      .map((p) => toRow(p, center.name))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  } catch {
    return [];
  }
}

// V2 suffix 28 Dec 2026: bust the day-long cache holding rows without
// the separate phone/email fields (see getPreviewLeadsV3 note).
export async function getSampleLeadsV2(): Promise<SampleTab[]> {
  "use cache";
  cacheLife("days");

  const tabs: SampleTab[] = [];
  try {
    const [dubai, kathmandu] = await Promise.all([
      queryPlaces("dentist", ["dentist"], 25.2048, 55.2708, 20, 12).catch(() => []),
      queryPlaces("restaurant", ["restaurant"], 27.7172, 85.324, 20, 12).catch(() => []),
    ]);
    const dubaiRows = dedupeByName(
      dubai.filter((p) => isPlausibleSampleRow(p, "dentist")),
    )
      .map((p) => toRow(p, "Dubai"))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    if (dubaiRows.length > 0) {
      tabs.push({ id: "dubai-dentists", label: "Dentists · Dubai", live: true, rows: dubaiRows });
    }
    const kathmanduRows = dedupeByName(
      kathmandu.filter((p) => isPlausibleSampleRow(p, "restaurant")),
    )
      .map((p) => toRow(p, "Kathmandu"))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    if (kathmanduRows.length > 0) {
      tabs.push({ id: "kathmandu-restaurants", label: "Restaurants · Kathmandu", live: true, rows: kathmanduRows });
    }
  } catch {
    // Fail open to the verified fallback below.
  }
  if (tabs.length === 0) {
    tabs.push({ id: "dubai-dentists", label: "Dentists · Dubai", live: false, rows: FALLBACK_DUBAI_DENTISTS });
  }
  return tabs;
}
