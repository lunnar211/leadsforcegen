#!/usr/bin/env python3
"""Per-part city extract (timeout-proof variant of ingest_overture_city.py).

Why this exists: the single COPY over all 16 Overture part files timed
out through the sandbox proxy (DuckDB `Timeout was reached`, 2026-10-24,
~/workspace/city_extract_karachi.log). Extract mode had no retry, unlike
counts mode. This script queries ONE part file at a time, retries that
part up to 3x, and writes one small CSV per part, so a failure or a VM
restart loses at most one part, never the whole city:

  python3 scripts/ingest_overture_city_per_part.py karachi 0
      -> data/places-city-karachi-part00.csv

Concatenate the part files (skipping repeated headers) for the full
city CSV that the existing Supabase import path expects:

  head -1 data/places-city-karachi-part00.csv > data/places-city-karachi.csv
  for f in data/places-city-karachi-part*.csv; do tail -n +2 "$f"; done >> data/places-city-karachi.csv

City boxes, licence, cleaning rules and column order are identical to
ingest_overture_city.py; only the part loop differs.
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ingest_overture_city import CITIES, box_expr, connect, part_urls  # noqa: E402

SOCIAL_HOSTS = ("facebook.com", "instagram.com", "tiktok.com", "linkedin.com",
                "x.com", "twitter.com", "youtube.com", "youtu.be")


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: ingest_overture_city_per_part.py <city> <part-index-0-based>")
    slug = sys.argv[1].lower()
    part_idx = int(sys.argv[2])
    if slug not in CITIES:
        raise SystemExit(f"Unknown city: {slug}. Known: {sorted(CITIES)}")
    urls = part_urls()
    if not (0 <= part_idx < len(urls)):
        raise SystemExit(f"part-index out of range: {part_idx} (0..{len(urls) - 1})")
    _, lat, lon, r = CITIES[slug]
    xmin, xmax, ymin, ymax = box_expr(lat, lon, r)
    out_dir = os.path.join(os.path.dirname(__file__), "..", "data")
    os.makedirs(out_dir, exist_ok=True)
    out = os.path.join(out_dir, f"places-city-{slug}-part{part_idx:02d}.csv")
    url = urls[part_idx]

    def like_any(col: str) -> str:
        return " OR ".join(f"lower({col}) LIKE '%{h}%'" for h in SOCIAL_HOSTS)

    q = f"""
    COPY (
      WITH base AS (
        SELECT
          id, names.primary AS name, basic_category AS category,
          (bbox.xmin + bbox.xmax) / 2 AS lon,
          (bbox.ymin + bbox.ymax) / 2 AS lat,
          phones[1] AS phone, websites[1] AS website_raw,
          emails[1] AS email, socials,
          addresses[1].freeform AS address,
          addresses[1].locality AS locality,
          addresses[1].country AS country, confidence
        FROM read_parquet(['{url}'])
        WHERE addresses[1].country IS NOT NULL
          AND coalesce(lower(operating_status), 'open') NOT LIKE '%closed%'
          AND confidence >= 0.3 AND names.primary IS NOT NULL
          AND (bbox.xmin + bbox.xmax) / 2 BETWEEN {xmin:.4f} AND {xmax:.4f}
          AND (bbox.ymin + bbox.ymax) / 2 BETWEEN {ymin:.4f} AND {ymax:.4f}
      )
      SELECT id, name, category, lat, lon, phone,
        CASE WHEN {like_any('website_raw')} THEN NULL ELSE website_raw END AS website,
        email,
        coalesce(to_json(CASE WHEN {like_any('website_raw')}
          THEN list_distinct(socials || [website_raw]) ELSE socials END), '[]') AS socials,
        address, locality, country, confidence, 'overture' AS source
      FROM base
    ) TO '{out}' (FORMAT CSV, HEADER)
    """
    con = connect()
    last_err = None
    for attempt in range(1, 4):
        try:
            con.execute(q)
            break
        except Exception as e:  # noqa: BLE001 - retry only, then re-raise
            last_err = e
            print(f"part {part_idx} attempt {attempt} failed: {e}", flush=True)
            if attempt == 3:
                raise
            time.sleep(20)
    raw = open(out, "rb").read()
    if b"\x00" in raw:
        open(out, "wb").write(raw.replace(b"\x00", b""))
    n = sum(1 for _ in open(out)) - 1
    print(f"{slug} part {part_idx}/{len(urls) - 1}: {n} rows -> {out} "
          f"({os.path.getsize(out) / 1_000_000:.1f} MB)", flush=True)


if __name__ == "__main__":
    main()
