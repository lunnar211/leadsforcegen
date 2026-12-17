# Data sources & licensing
- OpenStreetMap via Overpass/Nominatim/OSM API: ODbL 1.0, attribution
  "© OpenStreetMap contributors" preserved in provenance/exports.
  Public instances are fair-use: sequential queries, caching, bounded
  results (out center 150), circuit breakers. Large jobs must use
  regional PBF extracts into own DB, not bulk public Overpass.
- Overture Maps Places (stored DB): per its license, provenance kept.
- Google Programmable Search / Brave Search: official APIs, owner's
  keys, candidate websites only; contacts from the business's own site.
- AI (Groq/Gemini/OpenRouter): classification/normalization only;
  never invents companies or contacts (aiFieldAllowed guard).
- Never: Google Maps/LinkedIn/social scraping, login-gated or
  paywalled pages, leaked data, private individuals, guessed contacts.
