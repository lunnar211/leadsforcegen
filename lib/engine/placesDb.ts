import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serviceClient, supabaseFetch } from "@/lib/quota";
import { TAXONOMY, TAXONOMY_BY_NAME } from "@/lib/engine/taxonomy";

// Second stored-data window (2026-10-25, owner decision: free only).
// The main free project is nearly full, so city packs live in a second
// free Supabase project in the same org ("LeadForge-Packs"). Env-gated:
// when the vars are absent this client is null and behavior is exactly
// today's single-project path. Server-only vars, never NEXT_PUBLIC_.
function packsClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_PACKS_URL;
  const key = process.env.SUPABASE_PACKS_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false }, global: { fetch: supabaseFetch } });
}

// Stored business listings: Overture Maps Places, ingested monthly into
// the Supabase `places` table by scripts/ingest_overture.py. Overture's
// licence (CDLA-Permissive-2.0 / Apache-2.0) permits storing this data —
// unlike places APIs whose terms forbid keeping their results. Rows
// carry the contacts from the listing itself (phone / website / email /
// socials), which makes this the engine's richest source: measured on
// the 2026-10 release, ~85% of Dubai rows have a phone and ~55% an
// email; Kathmandu ~86% phone, ~69% email. Every query fails open to [].
export type PlaceRow = {
  id: string;
  name: string;
  category: string | null;
  lat: number;
  lon: number;
  phone: string | null;
  website: string | null;
  email: string | null;
  socials: string[] | null;
  address: string | null;
  locality: string | null;
  confidence: number;
};

// Canonical niche -> Overture basic_category values.
const BASE_CATEGORY_MAP: Record<string, string[]> = {
  dentist: ["dental_clinic", "dentist"],
  restaurant: ["restaurant", "fast_food_restaurant", "casual_eatery", "food_truck_stand", "food_service"],
  cafe: ["cafe", "coffee_shop", "non_alcoholic_beverage_venue", "smoothie_juice_bar"],
  hotel: ["hotel", "lodging", "bed_and_breakfast", "resort", "inn", "private_lodging"],
  pharmacy: ["pharmacy_and_drug_store"],
  clinic: ["primary_care_or_general_clinic", "hospital", "health_care", "medical_service", "outpatient_care_facility", "specialized_health_care", "walk_in_clinic"],
  gym: ["gym", "fitness_studio", "sport_or_fitness_facility", "sport_or_recreation_club"],
  salon: ["personal_or_beauty_service", "wellness_service", "personal_care_and_beauty_store"],
  plumber: ["plumber"],
  electrician: ["electrician"],
  lawyer: ["attorney_or_law_firm", "legal_service"],
  // Education & everyday services — category strings measured from the
  // loaded dataset itself (253 distinct categories, 2026-10-23).
  school: ["specialty_school", "high_school", "preschool", "elementary_school", "middle_school", "college_university", "educational_service", "education", "tutoring_service"],
  teacher: ["specialty_school", "high_school", "preschool", "elementary_school", "middle_school", "college_university", "educational_service", "education", "tutoring_service"],
  training: ["educational_service", "education", "specialty_school"],
  "real estate": ["real_estate_service"],
  bank: ["bank_or_credit_union"],
  "car dealer": ["auto_dealer", "vehicle_dealer"],
  "travel agency": ["travel_service"],
  // Software / IT (2026-11-08): "software engineers" in Dubai returned
  // empty even though Dubai holds hundreds of software firms — no
  // software entry existed, so the niche passed through unmapped and
  // only the full-phrase name match ran (0 rows). There is no
  // `software*` Overture category at all, so real software firms sit
  // scattered across these broad buckets — see BROAD_CATEGORY_NICHES
  // below, which pairs the category match with a name-term filter.
  // Any-industry expansion (2026-12-13): categories measured from the
  // stored Overture extracts themselves (277 distinct basic_category
  // values across AE/NP/London/Tokyo files), so every value below is
  // a real stored category, not a guessed taxonomy string. Broad
  // buckets pair with name terms via BROAD_CATEGORY_NICHES.
  bakery: ["food_and_beverage_store"],
  bar: ["bar", "lounge", "nightlife_venue", "dance_club", "brewery"],
  supermarket: ["convenience_store", "food_and_beverage_store", "discount_store", "superstore", "department_store"],
  "car repair": ["automotive_service", "vehicle_service"],
  vet: ["animal_or_pet_service", "animal_and_pet_store"],
  florist: ["flowers_and_gifts_store"],
  bookstore: ["books_music_and_video_store"],
  optician: ["vision_or_eye_care_clinic"],
  accountant: ["financial_service", "professional_service"],
  architect: ["design_service", "building_or_construction_service"],
  construction: ["building_or_construction_service"],
  manufacturer: ["manufacturer", "b2b_industrial_and_machine_service", "industrial_facility_or_service"],
  wholesale: ["wholesaler", "supplier_or_distributor", "warehouse_club_store"],
  logistics: ["shipping_or_delivery_service", "b2b_transportation_and_storage_service", "storage_facility"],
  marketing: ["media_service", "design_service", "professional_service"],
  media: ["media_service", "radio_station", "television_station"],
  "event planner": ["event_or_party_service", "event_venue"],
  cleaning: ["home_service"],
  "home service": ["home_service"],
  clothing: ["fashion_and_apparel_store"],
  electronics: ["electronics_store"],
  furniture: ["hardware_home_and_garden_store"],
  hardware: ["hardware_home_and_garden_store"],
  jewelry: ["specialty_store", "flowers_and_gifts_store"],
  "pet store": ["animal_and_pet_store", "animal_or_pet_service"],
  laundry: ["laundry_service"],
  printing: ["printing_service"],
  security: ["security_service"],
  insurance: ["financial_service"],
  "financial advisor": ["financial_service"],
  mortgage: ["financial_service", "real_estate_service"],
  "property management": ["housing_or_property_service", "real_estate_service", "rental_service"],
  rental: ["rental_service", "recreational_equipment_rental"],
  taxi: ["taxi_or_ride_share_service"],
  agriculture: ["agricultural_service", "farm"],
  energy: ["b2b_energy_and_utility_service", "electric_utility_provider", "public_utility"],
  telecom: ["telecommunications_service"],
  "gas station": ["gas_station", "fueling_station", "ev_charging_station"],
  "shopping mall": ["shopping_mall", "shopping"],
  museum: ["museum", "art_gallery", "cultural_center"],
  cinema: ["movie_theater"],
  theatre: ["theatre_venue", "performing_arts_venue", "music_venue"],
  spa: ["wellness_service", "personal_or_beauty_service"],
  "mental health": ["behavioral_or_mental_health_clinic"],
  "senior care": ["senior_living_facility", "family_service"],
  childcare: ["preschool", "family_service"],
  university: ["college_university"],
  research: ["research_institute", "b2b_science_and_technology_service"],
  nonprofit: ["civic_organization", "social_or_community_service", "community_center"],
  government: ["government_office", "government_department"],
  "sports store": ["sporting_goods_store"],
  "toy store": ["toys_and_games_store"],
  "office supplies": ["office_supply_store"],
  "music store": ["musical_instrument_and_pro_audio_store"],
  photography: ["media_service", "design_service"],
  catering: ["food_service", "event_or_party_service"],
  "food truck": ["food_truck_stand"],
  brewery: ["brewery", "distillery", "winery"],
  campground: ["campground", "rv_park"],
  marina: ["marina"],
  "golf course": ["golf_course", "country_club"],
  software: ["technical_service", "b2b_science_and_technology_service", "design_service", "professional_service", "corporate_or_business_office"],
  // Generic broad search (2026-12-16): "businesses / companies / shops /
  // any industry" means ANY business in the area. Empty category list is
  // the marker queryOne uses for an unfiltered area query (see below) —
  // previously "shop" silently meant supermarket and "businesses"
  // matched nothing at all.
  business: [],
  // Extra trades users actually type (2026-12-16 broad-query fix).
  // Broad buckets pair with name terms via BROAD_CATEGORY_NICHES.
  textile: ["manufacturer", "fashion_and_apparel_store", "wholesaler"],
  pharmaceutical: ["manufacturer", "pharmacy_and_drug_store", "b2b_science_and_technology_service"],
  packaging: ["manufacturer", "supplier_or_distributor", "wholesaler"],
  chemical: ["manufacturer", "b2b_industrial_and_machine_service"],
  steel: ["manufacturer", "b2b_industrial_and_machine_service", "supplier_or_distributor"],
};

// Niches whose CATEGORY_MAP buckets are so broad (e.g. every
// professional_service firm, not just software houses) that a bare
// category match would return the wrong trade. For these, queryOne
// pairs the category match with the name-term filter so a returned
// row is both in a plausible bucket AND named like the trade.
// Merged with the worldwide occupation taxonomy (taxonomy.ts): every
// taxonomy niche gets its broad Overture buckets so the stored DB can
// answer it in covered cities; existing precise mappings win.
const CATEGORY_MAP: Record<string, string[]> = { ...BASE_CATEGORY_MAP };
for (const t of TAXONOMY) {
  if (!CATEGORY_MAP[t.name] && t.categories.length) CATEGORY_MAP[t.name] = t.categories;
}

const BROAD_CATEGORY_NICHES = new Set(["software", "bakery", "accountant", "architect", "marketing", "cleaning", "insurance", "financial advisor", "mortgage", "jewelry", "photography", "furniture", "textile", "pharmaceutical", "packaging", "chemical", "steel", "manufacturer", ...TAXONOMY.map((t) => t.name)]);

// COUNTRY SEARCH (2026-11-08): a whole country has no usable center
// point — Nominatim puts the UAE at (24.0, 54.0), which is desert, so
// a 20 km box around it held 0 software rows even though the stored
// DB holds 134,144 UAE rows. A country search therefore queries a
// bounding box over the country's stored coverage instead, using the
// existing lat/lon columns — no schema change, no country column.
// Boxes cover exactly the countries/regions actually stored:
// AE + NP whole countries; US = contiguous US (stored US rows are
// New York + Seattle only); PK = Pakistan (stored rows are Karachi);
// BD = Bangladesh (stored rows are Dhaka); GB = United Kingdom
// (London rows live in the packs project, when loaded). The PK box
// stops at lon 75.5 on purpose: Delhi (77.2E) is NOT stored, and a
// wider box would return Indian businesses for a Pakistan search.
// The raw Nominatim bbox is NOT used: for the USA it spans the whole
// globe's longitude (-180..180), which would return every stored
// country's rows for a USA search.
export type CountryBox = { minLat: number; maxLat: number; minLon: number; maxLon: number };
export const COUNTRY_BOXES: Record<string, CountryBox> = {
  AE: { minLat: 22.6316214, maxLat: 26.1517219, minLon: 51.4160714, maxLon: 56.6024458 },
  NP: { minLat: 26.3477581, maxLat: 30.446945, minLon: 80.0570812, maxLon: 88.2015257 },
  US: { minLat: 24.5, maxLat: 49.4, minLon: -124.8, maxLon: -66.9 },
  PK: { minLat: 23.7, maxLat: 37.1, minLon: 60.9, maxLon: 75.5 },
  BD: { minLat: 20.7, maxLat: 26.6, minLon: 88.0, maxLon: 92.7 },
  GB: { minLat: 49.9, maxLat: 58.7, minLon: -8.6, maxLon: 1.8 },
  // CA: Toronto pack lives in the packs project; box is Canada-wide
  // so a Canada search returns the stored Toronto rows, labelled
  // country-wide in the UI note.
  CA: { minLat: 41.7, maxLat: 83.1, minLon: -141.0, maxLon: -52.6 },
};

// Location text -> country code, used when Nominatim gives no
// country_code (keys are the location lowercased with all
// non-alphanumerics stripped, so "U.A.E." and "UAE" both match).
const COUNTRY_ALIASES: Record<string, string> = {
  uae: "AE",
  unitedarabemirates: "AE",
  emirates: "AE",
  usa: "US",
  us: "US",
  unitedstates: "US",
  unitedstatesofamerica: "US",
  america: "US",
  uk: "GB",
  unitedkingdom: "GB",
  greatbritain: "GB",
  england: "GB",
  nepal: "NP",
  pakistan: "PK",
  bangladesh: "BD",
  canada: "CA",
};

/** Resolve a country-level location to its stored-coverage box, or
 * null when the country is not in the stored database. Prefers the
 * Nominatim country_code; falls back to the alias map. */
export function countryBoxFor(location: string, countryCode?: string | null): CountryBox | null {
  const code = (countryCode || "").toUpperCase();
  if (code && COUNTRY_BOXES[code]) return COUNTRY_BOXES[code];
  const key = location.toLowerCase().replace(/[^a-z0-9]/g, "");
  const alias = COUNTRY_ALIASES[key];
  if (alias && COUNTRY_BOXES[alias]) return COUNTRY_BOXES[alias];
  return null;
}

const FIELDS = "id,name,category,lat,lon,phone,website,email,socials,address,locality,confidence";

/** Canonical niches the stored database can answer by category. */
export const KNOWN_NICHES = Object.keys(CATEGORY_MAP);

/**
 * Match free-text tokens against the category vocabulary (key words +
 * category strings, e.g. "dental" matches dental_clinic -> dentist).
 * Exact-token equality only — never substring, so "car" can't match
 * "care" or "carrefour". Returns the best-scoring canonical niche, or
 * null when no token matches anything.
 */
const GENERIC_MATCH_TOKENS = new Set([
  "maker", "shop", "store", "centre", "center", "studio", "agency",
  "dealer", "supplier", "service", "company", "business", "industry",
  "factory", "centre", "specialist", "expert", "professional",
]);

export function matchNicheByTokens(tokens: string[]): string | null {
  // Generic tokens alone ("candle maker" -> maker) must not force a
  // wrong category; those occupations go to the free-text OSM leg.
  const meaningful = tokens.filter((t) => !GENERIC_MATCH_TOKENS.has(t));
  if (!meaningful.length) return null;
  let best: string | null = null;
  let bestScore = 0;
  for (const [key, cats] of Object.entries(CATEGORY_MAP)) {
    const entry = TAXONOMY_BY_NAME.get(key);
    const nameVocab = new Set<string>();
    for (const part of [key, ...(entry?.aliases ?? []), ...(entry?.terms ?? [])]) {
      for (const t of part.split(/[^a-z0-9]+/)) if (t) nameVocab.add(t);
    }
    const catVocab = new Set<string>();
    for (const part of cats) {
      for (const t of part.split(/[^a-z0-9]+/)) if (t) catVocab.add(t);
    }
    let score = 0;
    for (const tok of meaningful) {
      if (nameVocab.has(tok)) score += 2;
      else if (catVocab.has(tok)) score += 1;
    }
    if (score > bestScore) { bestScore = score; best = key; }
  }
  return bestScore > 0 ? best : null;
}

async function queryOne(
  sb: SupabaseClient,
  niche: string,
  terms: string[],
  lat: number,
  lon: number,
  radiusKm: number,
  limit: number,
  bbox?: CountryBox,
): Promise<PlaceRow[]> {
  const dLat = radiusKm / 111;
  const dLon = radiusKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  // Country box replaces the radius box when given (bbox wins over
  // the center point). Guard the antimeridian: a box whose minLon
  // exceeds maxLon would match nothing, so fall back to the radius.
  const useBox = Boolean(bbox) && bbox!.minLon <= bbox!.maxLon;
  const latMin = useBox ? bbox!.minLat : lat - dLat;
  const latMax = useBox ? bbox!.maxLat : lat + dLat;
  const lonMin = useBox ? bbox!.minLon : lon - dLon;
  const lonMax = useBox ? bbox!.maxLon : lon + dLon;
  // Name terms, split into individual tokens: a multi-word term such
  // as "software engineers" must OR its tokens (%software%,
  // %engineer%, ...) — the full phrase alone matches 0 rows in Dubai
  // while the tokens match 281 real businesses. Four tokens max:
  // software needs software/developer/development/engineer.
  const safeTerms = [...new Set(
    terms
      .flatMap((t) => t.toLowerCase().split(/[^a-z0-9]+/))
      .map((t) => t.replace(/[%_,()]/g, "").trim())
      .filter((t) => t.length >= 3),
  )].slice(0, 4);
  const nameOrClause = safeTerms.map((t) => `name.ilike.%${t}%`).join(",");
  try {
    let rows: PlaceRow[] = [];
    // Generic "any business" search: no category or name filter at
    // all — every stored business in the box, best listings first.
    if (niche === "business") {
      const { data, error } = await sb
        .from("places")
        .select(FIELDS)
        .gte("lat", latMin).lte("lat", latMax)
        .gte("lon", lonMin).lte("lon", lonMax)
        .order("confidence", { ascending: false })
        .limit(limit * 3);
      return !error && data ? (data as PlaceRow[]) : [];
    }
    const cats = CATEGORY_MAP[niche];
    if (cats?.length) {
      let q = sb
        .from("places")
        .select(FIELDS)
        .gte("lat", latMin).lte("lat", latMax)
        .gte("lon", lonMin).lte("lon", lonMax)
        .in("category", cats);
      // Broad buckets (see BROAD_CATEGORY_NICHES): require the name to
      // look like the trade too, so a software search doesn't return
      // every professional-services firm in the box.
      if (BROAD_CATEGORY_NICHES.has(niche) && nameOrClause) q = q.or(nameOrClause);
      const { data, error } = await q
        .order("confidence", { ascending: false })
        .limit(limit * 3);
      if (!error && data) rows = data as PlaceRow[];
    }
    if (rows.length < Math.min(5, limit)) {
      // Name-term fallback: covers niches/categories the map doesn't know.
      if (safeTerms.length) {
        const { data, error } = await sb
          .from("places")
          .select(FIELDS)
          .gte("lat", latMin).lte("lat", latMax)
          .gte("lon", lonMin).lte("lon", lonMax)
          .or(nameOrClause)
          .order("confidence", { ascending: false })
          .limit(limit * 3);
        if (!error && data) {
          const seen = new Set(rows.map((r) => r.id));
          for (const r of data as PlaceRow[]) if (!seen.has(r.id)) rows.push(r);
        }
      }
    }
    return rows;
  } catch {
    return [];
  }
}

export async function queryPlaces(
  niche: string,
  terms: string[],
  lat: number,
  lon: number,
  radiusKm: number,
  limit: number,
  bbox?: CountryBox,
): Promise<PlaceRow[]> {
  // Fan-out: main project + packs project in parallel, merged by id.
  // A failing client returns [] from queryOne, so one project's outage
  // can never lose the other project's rows. With no packs env vars
  // this is exactly the old single-client path.
  const clients = [serviceClient(), packsClient()].filter(
    (c): c is SupabaseClient => Boolean(c),
  );
  if (!clients.length) return [];
  const results = await Promise.all(
    clients.map((c) => queryOne(c, niche, terms, lat, lon, radiusKm, limit, bbox)),
  );
  const seen = new Set<string>();
  const merged: PlaceRow[] = [];
  for (const rows of results)
    for (const r of rows)
      if (!seen.has(r.id)) {
        seen.add(r.id);
        merged.push(r);
      }
  return merged;
}
