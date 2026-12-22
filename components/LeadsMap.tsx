"use client";
// Map view for lead results (2026-12-22, owner request: "map bata pani
// data fetch garna sakinchha"). Data legs already fetch from public
// OpenStreetMap (Nominatim/Overpass/OSM API) and stored Overture Maps
// places — never Google Maps scraping. This component only DISPLAYS
// the coordinates those legs returned, on CARTO's free basemap tiles
// (OpenStreetMap data, attribution below). No map library, no API key.
import { useMemo, useState } from "react";
import { type Lead } from "@/lib/types";

const W = 960;
const H = 420;
const TILE = 256;

function worldXY(lat: number, lon: number, zoom: number) {
  const scale = TILE * 2 ** zoom;
  const x = ((lon + 180) / 360) * scale;
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function osmLeadUrl(lead: Lead): string | null {
  if (lead.lat === undefined || lead.lon === undefined) return null;
  return `https://www.openstreetmap.org/?mlat=${lead.lat}&mlon=${lead.lon}#map=16/${lead.lat}/${lead.lon}`;
}

export default function LeadsMap({ leads }: { leads: Lead[] }) {
  const pins = useMemo(
    () =>
      leads.filter(
        (l): l is Lead & { lat: number; lon: number } =>
          typeof l.lat === "number" && typeof l.lon === "number" &&
          Number.isFinite(l.lat) && Number.isFinite(l.lon),
      ),
    [leads],
  );
  const [zoomDelta, setZoomDelta] = useState(0);
  const [active, setActive] = useState(0);

  const view = useMemo(() => {
    if (!pins.length) return null;
    // Fit zoom: largest zoom where every pin fits the frame with margin.
    let fit = 3;
    for (let z = 16; z >= 3; z--) {
      const pts = pins.map((p) => worldXY(p.lat, p.lon, z));
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      if (Math.max(...xs) - Math.min(...xs) <= W - 90 && Math.max(...ys) - Math.min(...ys) <= H - 90) {
        fit = z;
        break;
      }
    }
    const zoom = Math.max(3, Math.min(18, fit + zoomDelta));
    const pts = pins.map((p) => worldXY(p.lat, p.lon, zoom));
    const cx = (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2;
    const cy = (Math.min(...pts.map((p) => p.y)) + Math.max(...pts.map((p) => p.y))) / 2;
    const left = cx - W / 2;
    const top = cy - H / 2;
    const maxTile = 2 ** zoom;
    const tiles: { key: string; src: string; leftPct: number; topPct: number; sizePct: number }[] = [];
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + W) / TILE); tx++) {
      for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + H) / TILE); ty++) {
        if (ty < 0 || ty >= maxTile) continue;
        const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
        tiles.push({
          key: `${zoom}/${tx}/${ty}`,
          src: `https://basemaps.cartocdn.com/light_all/${zoom}/${wrappedX}/${ty}.png`,
          leftPct: ((tx * TILE - left) / W) * 100,
          topPct: ((ty * TILE - top) / H) * 100,
          sizePct: (TILE / W) * 100,
        });
      }
    }
    return {
      zoom,
      tiles,
      markers: pts.map((p) => ({ xPct: ((p.x - left) / W) * 100, yPct: ((p.y - top) / H) * 100 })),
    };
  }, [pins, zoomDelta]);

  if (!view || !pins.length) return null;
  const lead = pins[Math.min(active, pins.length - 1)];
  const osmUrl = osmLeadUrl(lead);

  return (
    <section className="card mt-3 overflow-hidden" aria-label="Map of lead results">
      <div className="flex flex-wrap items-center justify-between gap-2 p-4 pb-3">
        <h3 className="font-semibold text-fg">
          Map view <span className="text-sm font-normal text-muted">— {pins.length} of {leads.length} leads have map coordinates (OpenStreetMap / Overture public data)</span>
        </h3>
        <div className="flex gap-2" role="group" aria-label="Map zoom">
          <button type="button" className="btn-ghost !min-h-[44px] px-3 text-sm" onClick={() => setZoomDelta((d) => Math.max(-2, d - 1))} aria-label="Zoom map out">−</button>
          <button type="button" className="btn-ghost !min-h-[44px] px-3 text-sm" onClick={() => setZoomDelta((d) => Math.min(3, d + 1))} aria-label="Zoom map in">+</button>
        </div>
      </div>
      <div className="relative w-full overflow-hidden bg-surface" style={{ aspectRatio: `${W} / ${H}` }}>
        {view.tiles.map((t) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={t.key}
            src={t.src}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="absolute select-none"
            style={{ left: `${t.leftPct}%`, top: `${t.topPct}%`, width: `${t.sizePct}%`, height: `${(TILE / H) * 100}%` }}
            draggable={false}
          />
        ))}
        {view.markers.map((m, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setActive(i)}
            aria-label={`Show ${pins[i].company} on map`}
            aria-pressed={i === active}
            className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white shadow-md"
            style={{
              left: `${m.xPct}%`,
              top: `${m.yPct}%`,
              background: i === active ? "var(--danger, #dc2626)" : "var(--accent)",
              zIndex: i === active ? 3 : 2,
            }}
          >
            {i + 1}
          </button>
        ))}
        <p className="absolute bottom-1 right-2 z-[4] rounded bg-white/85 px-1.5 py-0.5 text-[10px] text-neutral-700">
          © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors © <a className="underline" href="https://carto.com/attributions" target="_blank" rel="noreferrer">CARTO</a>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4 pt-3 text-sm">
        <span className="font-semibold text-fg">{active + 1}. {lead.company}</span>
        {(lead.address || lead.location) && <span className="text-muted">{lead.address || lead.location}</span>}
        {lead.phone && <a className="text-accent-text underline" href={`tel:${lead.phone.replace(/[^+\d]/g, "")}`}>{lead.phone}</a>}
        {lead.email && <a className="text-accent-text underline" href={`mailto:${lead.email}`}>{lead.email}</a>}
        {osmUrl && (
          <a className="text-accent-text underline" href={osmUrl} target="_blank" rel="noreferrer">
            Open in OpenStreetMap
          </a>
        )}
      </div>
    </section>
  );
}
