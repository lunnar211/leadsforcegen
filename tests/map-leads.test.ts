import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("map view uses OSM/Overture coordinates only, never Google Maps", () => {
  const map = read("components/LeadsMap.tsx");
  const search = read("lib/engine/search.ts");
  const dashboard = read("app/dashboard/page.tsx");
  const internal = read("app/api/internal/leads/route.ts");
  assert.match(map, /basemaps\.cartocdn\.com\/light_all/);
  assert.match(map, /openstreetmap\.org\/copyright/);
  assert.match(map, /carto\.com\/attributions/);
  assert.doesNotMatch(map + dashboard, /google\.com\/maps|maps\.googleapis|tile\.openstreetmap/);
  // Coordinates flow: OSM element + Overture row -> candidate -> lead -> API
  assert.match(search, /lat: elLat/);
  assert.match(search, /lat: p\.lat/);
  assert.match(search, /lat: c\.lat/);
  assert.match(internal, /lat: l\.lat/);
  assert.match(dashboard, /<LeadsMap leads=\{visibleLeads\} \/>/);
  assert.match(dashboard, /"latitude", "longitude", "map_url"/);
});
