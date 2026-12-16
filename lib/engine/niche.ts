// Industry phrase resolution (pure, unit-tested in tests/niche.test.ts).
// Extracted from search.ts 2026-12-16 so broad-query mapping can be
// tested without the server-only engine imports.
import { TAXONOMY_ALIASES } from "./taxonomy.ts";

// Users misspell industries constantly ("Dantist", "Resturant") — and a
// map search with the wrong spelling finds nothing. Normalize common
// niches (and near-miss spellings, via edit distance) to a canonical term
// before building the map query. Unknown niches pass through unchanged.
const BASE_CANONICAL_NICHE: Record<string, string> = {
  dentist: "dentist", dentists: "dentist", dantist: "dentist", dental: "dentist",
  restaurant: "restaurant", restaurants: "restaurant", resturant: "restaurant", restraunt: "restaurant",
  cafe: "cafe", cafes: "cafe", coffee: "cafe",
  hotel: "hotel", hotels: "hotel",
  plumber: "plumber", plumbers: "plumber", plumbing: "plumber",
  electrician: "electrician", electricians: "electrician", eletrician: "electrician", electrical: "electrician",
  salon: "salon", salons: "salon", hairdresser: "salon", hairdressers: "salon", barber: "salon",
  gym: "gym", gyms: "gym", fitness: "gym",
  pharmacy: "pharmacy", pharmacies: "pharmacy", pharmcy: "pharmacy", chemist: "pharmacy",
  clinic: "clinic", clinics: "clinic", clinc: "clinic", hospital: "clinic", doctor: "clinic", doctors: "clinic",
  lawyer: "lawyer", lawyers: "lawyer", lawer: "lawyer", attorney: "lawyer", attorneys: "lawyer", legal: "lawyer",
  // Car family (2026-10-24: "Car owners" in Dubai returned empty even
  // though Dubai holds car dealers — no car entry existed at all, so the
  // niche passed through unmapped and matched nothing anywhere).
  car: "car dealer", cars: "car dealer", "car dealer": "car dealer", "car dealers": "car dealer",
  "car owners": "car dealer", "auto dealer": "car dealer", "auto dealers": "car dealer", automotive: "car dealer",
  // Plurals for niches the category map already knows (same bug class:
  // "schools"/"banks" passed through unmapped and only name-matched).
  school: "school", schools: "school", teacher: "teacher", teachers: "teacher",
  bank: "bank", banks: "bank", "real estate": "real estate", "travel agency": "travel agency",
  "travel agencies": "travel agency", training: "training",
  // Software / IT (2026-11-08): "software engineers" in Dubai returned
  // empty — no software entry existed at all, so the niche passed
  // through unmapped and matched nothing anywhere.
  software: "software", "software engineer": "software", "software engineers": "software",
  "software developer": "software", "software developers": "software",
  developer: "software", developers: "software",
  "software company": "software", "software companies": "software",
  "it company": "software", "it companies": "software", "it services": "software",
  it: "software", "tech company": "software", "tech companies": "software",
  // Any-industry expansion (2026-12-13)
  bakery: "bakery", bakeries: "bakery", bar: "bar", bars: "bar", pub: "bar", pubs: "bar",
  supermarket: "supermarket", supermarkets: "supermarket", grocery: "supermarket", groceries: "supermarket",
  "car repair": "car repair", mechanic: "car repair", mechanics: "car repair", garage: "car repair",
  vet: "vet", vets: "vet", veterinary: "vet", florist: "florist", florists: "florist",
  bookstore: "bookstore", bookstores: "bookstore", optician: "optician", opticians: "optician",
  accountant: "accountant", accountants: "accountant", accounting: "accountant",
  architect: "architect", architects: "architect", architecture: "architect",
  construction: "construction", builder: "construction", builders: "construction", contractor: "construction", contractors: "construction",
  manufacturer: "manufacturer", manufacturers: "manufacturer", factory: "manufacturer", factories: "manufacturer", manufacturing: "manufacturer",
  wholesale: "wholesale", wholesaler: "wholesale", wholesalers: "wholesale", distributor: "wholesale", distributors: "wholesale",
  logistics: "logistics", shipping: "logistics", courier: "logistics", freight: "logistics",
  marketing: "marketing", "marketing agency": "marketing", advertising: "marketing",
  media: "media", "event planner": "event planner", "event planners": "event planner", events: "event planner",
  cleaning: "cleaning", "cleaning service": "cleaning", clothing: "clothing", fashion: "clothing", boutique: "clothing",
  electronics: "electronics", furniture: "furniture", hardware: "hardware", jewelry: "jewelry", jewellery: "jewelry",
  "pet store": "pet store", laundry: "laundry", printing: "printing", security: "security",
  insurance: "insurance", "financial advisor": "financial advisor", mortgage: "mortgage",
  "property management": "property management", rental: "rental", rentals: "rental", taxi: "taxi",
  agriculture: "agriculture", farm: "agriculture", farms: "agriculture", energy: "energy", telecom: "telecom",
  "gas station": "gas station", "shopping mall": "shopping mall", mall: "shopping mall",
  museum: "museum", museums: "museum", cinema: "cinema", theatre: "theatre", theater: "theatre",
  spa: "spa", spas: "spa", "mental health": "mental health", "senior care": "senior care",
  childcare: "childcare", university: "university", universities: "university", research: "research",
  nonprofit: "nonprofit", "non profit": "nonprofit", government: "government",
  "sports store": "sports store", "toy store": "toy store", "office supplies": "office supplies",
  "music store": "music store", photography: "photography", photographer: "photography",
  catering: "catering", "food truck": "food truck", brewery: "brewery", campground: "campground",
  marina: "marina", "golf course": "golf course",
  // Generic broad search (2026-12-16): "any businesses / companies /
  // shops" must return businesses of every kind in the area — "shop"
  // used to silently mean supermarket and "businesses" matched
  // nothing. All of these resolve to the generic "business" niche.
  business: "business", businesses: "business", company: "business", companies: "business",
  shop: "business", shops: "business", store: "business", stores: "business", retail: "business",
  any: "business", all: "business", "any business": "business", "any businesses": "business",
  "all businesses": "business", "local business": "business", "local businesses": "business",
  "small business": "business", "small businesses": "business", sme: "business", smes: "business",
  startup: "business", startups: "business", industry: "business", industries: "business",
  leads: "business", clients: "business", customers: "business", vendors: "business", vendor: "business",
  // Plain-words trades users type (2026-12-16 broad-query fix).
  education: "school", healthcare: "clinic", "health care": "clinic", hospitality: "hotel",
  tourism: "travel agency", tours: "travel agency", "tour operator": "travel agency",
  finance: "financial advisor", financial: "financial advisor", banking: "bank",
  "digital marketing": "marketing", "social media agency": "marketing", "seo agency": "marketing",
  "web design": "software", "website design": "software", "app development": "software",
  cybersecurity: "software", "cyber security": "software", "security guard": "security",
  "phone repair": "electronics", "mobile repair": "electronics", "computer repair": "electronics",
  "laptop repair": "electronics", "it support": "software",
  "wedding planner": "event planner", "wedding planners": "event planner",
  "real estate agent": "real estate", "real estate agents": "real estate", "real estate broker": "real estate",
  "import export": "wholesale", trading: "wholesale", "trading company": "wholesale",
  "fast food": "restaurant", pizza: "restaurant", "juice bar": "cafe",
  "beauty salon": "salon", "hair salon": "salon", "nail salon": "salon", massage: "spa",
  yoga: "gym", physiotherapy: "clinic", physio: "clinic", chiropractor: "clinic",
  dermatologist: "clinic", pediatrician: "clinic", orthodontist: "dentist",
  "veterinary clinic": "vet", "pet shop": "pet store", "car rental": "rental",
  "driving school": "school", "interior design": "furniture", "interior designer": "furniture",
  "printing press": "printing", "courier service": "logistics", solar: "energy", "renewable energy": "energy",
  textile: "textile", textiles: "textile", garment: "textile", garments: "textile", fabric: "textile",
  pharmaceutical: "pharmaceutical", pharmaceuticals: "pharmaceutical", pharma: "pharmaceutical",
  packaging: "packaging", chemical: "chemical", chemicals: "chemical", steel: "steel",
  "auto parts": "car repair", "spare parts": "car repair", loan: "mortgage", loans: "mortgage",
  "fix phones": "electronics", "fix phone": "electronics",
};

// Merged vocabulary: base map + 332-entry worldwide occupation taxonomy
// (taxonomy.ts). Taxonomy wins conflicts because it is more specific
// ("chiropractor" -> chiropractor, not generic clinic; "fast food" ->
// fast food, not generic restaurant). Occupations in neither map pass
// through unchanged and are searched by the free-text OSM fallback.
export const CANONICAL_NICHE: Record<string, string> = {
  ...BASE_CANONICAL_NICHE,
  ...TAXONOMY_ALIASES,
};

function levenshtein(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

export function normalizeNiche(raw: string): string {
  // Strip filler users wrap around the trade ("find me dentists",
  // "list of restaurants near me", "best hotels please") and trailing
  // punctuation, so the exact map below can hit.
  let base = raw.toLowerCase().trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ");
  base = base
    .replace(/^(please\s+)?(find( me)?|show( me)?|list( of)?|search( for)?|looking for|i need|i want|get me|give me)\s+/, "")
    .replace(/^(best|top|good|local)\s+/, "")
    .replace(/\s+(near me|nearby|please|leads|list)$/, "")
    .trim();
  if (!base) return base;
  if (CANONICAL_NICHE[base]) return CANONICAL_NICHE[base];
  // Plural of a known phrase: "tyre shops" -> "tyre shop",
  // "drone pilots" -> "drone pilot" (alias of drone services).
  const singularBase = base.replace(/(ies)$/, "y").replace(/([^s])s$/, "$1");
  if (singularBase !== base && CANONICAL_NICHE[singularBase]) return CANONICAL_NICHE[singularBase];
  // Longest canonical phrase contained in the query wins:
  // "digital marketing agency" -> marketing, "car repair shop" ->
  // car repair, "real estate agents in dubai" -> real estate.
  // Generic keys (shop/company/business...) are excluded here so a
  // specific trade in the same phrase always beats the generic word.
  const GENERIC_KEYS = new Set(["business", "businesses", "company", "companies", "shop", "shops", "store", "stores", "any", "all", "industry", "industries", "leads", "clients", "customers", "vendor", "vendors", "retail"]);
  // Earliest phrase wins, longest breaks ties: in "textile factories"
  // the modifier (textile) is the trade, not the longer "factories".
  let phraseHit = "";
  let phraseAt = Infinity;
  for (const key of Object.keys(CANONICAL_NICHE)) {
    if (key.length < 4 || GENERIC_KEYS.has(key)) continue;
    if (!base.includes(key)) continue; // cheap pre-filter over 1,600+ keys
    const re = new RegExp(`(^|[^a-z0-9])(${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(e?s)?([^a-z0-9]|$)`);
    const m = re.exec(base);
    if (!m) continue;
    const at = m.index + m[1].length;
    if (at < phraseAt || (at === phraseAt && key.length > phraseHit.length)) {
      phraseHit = key;
      phraseAt = at;
    }
  }
  if (phraseHit) return CANONICAL_NICHE[phraseHit];
  if (base.length >= 5 && !base.includes(" ")) {
    // Near-miss spelling only: same first letter, distance 1 for
    // short words / 2 for long ones, single-word keys only. The old
    // loose match could send an unknown trade to a wrong category.
    let bestKey = "";
    let bestDist = base.length >= 8 ? 3 : 2;
    for (const key of Object.keys(CANONICAL_NICHE)) {
      if (key.includes(" ") || key[0] !== base[0]) continue;
      const d = levenshtein(base, key);
      if (d < bestDist) { bestDist = d; bestKey = key; }
    }
    if (bestKey) return CANONICAL_NICHE[bestKey];
  }
  return base;
}

