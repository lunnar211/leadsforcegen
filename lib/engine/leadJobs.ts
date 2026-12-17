// One-click lead discovery: bounded partition planning, durable job
// state machine, deterministic dedupe + provenance + suppression
// (2026-12-17 master prompt). Pure logic — persistence lives in
// Supabase (supabase/lead-jobs.sql, owner-run); until that migration
// runs, jobs are planned/previewed honestly and never claimed durable.
//
// Hard rules: no unbounded "scrape the world" request; a maximum
// record count is mandatory; AI may classify/suggest but may NEVER
// invent a company, address, phone, website or email.

import { TAXONOMY, isTaxonomyNiche } from "./taxonomy.ts";

export const TAXONOMY_VERSION = "2026-12-17.1";

export const JOB_PHASES = [
  "PLANNED", "QUEUED", "GEOGRAPHY_RESOLVED", "PARTITIONING", "COLLECTING",
  "NORMALIZING", "DEDUPLICATING", "CLASSIFYING", "QUALITY_REVIEW",
  "COMPLETED", "PARTIALLY_COMPLETED", "PAUSED", "CANCELLED", "FAILED",
] as const;
export type JobPhase = (typeof JOB_PHASES)[number];

const TRANSITIONS: Record<JobPhase, JobPhase[]> = {
  PLANNED: ["QUEUED", "CANCELLED"],
  QUEUED: ["GEOGRAPHY_RESOLVED", "PAUSED", "CANCELLED", "FAILED"],
  GEOGRAPHY_RESOLVED: ["PARTITIONING", "PAUSED", "CANCELLED", "FAILED"],
  PARTITIONING: ["COLLECTING", "PAUSED", "CANCELLED", "FAILED"],
  COLLECTING: ["NORMALIZING", "PAUSED", "CANCELLED", "FAILED"],
  NORMALIZING: ["DEDUPLICATING", "PAUSED", "CANCELLED", "FAILED"],
  DEDUPLICATING: ["CLASSIFYING", "PAUSED", "CANCELLED", "FAILED"],
  CLASSIFYING: ["QUALITY_REVIEW", "PAUSED", "CANCELLED", "FAILED"],
  QUALITY_REVIEW: ["COMPLETED", "PARTIALLY_COMPLETED", "PAUSED", "CANCELLED", "FAILED"],
  PAUSED: ["QUEUED", "CANCELLED"],
  COMPLETED: [], PARTIALLY_COMPLETED: ["QUEUED"], CANCELLED: [], FAILED: ["QUEUED"],
};
export function canTransition(from: JobPhase, to: JobPhase): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export interface JobPlanInput {
  geographies: string[];
  categories: string[];
  sources: string[];
  maxRecords: number;
  maxPartitions?: number;
}
export interface JobPartition { stepId: string; geography: string; category: string; source: string; idempotencyKey: string }
export interface JobPlan {
  taxonomyVersion: string;
  partitions: JobPartition[];
  partitionCount: number;
  maxRecords: number;
  coverage: { requested: number; matched: number; unmapped: string[] };
}

function stableKey(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function planLeadJob(input: JobPlanInput): JobPlan {
  const maxPartitions = input.maxPartitions ?? 500;
  if (!Number.isFinite(input.maxRecords) || input.maxRecords <= 0)
    throw new Error("A maximum record count is required — unbounded jobs are never run.");
  if (input.maxRecords > 100_000) throw new Error("maxRecords capped at 100,000 per job.");
  const geos = [...new Set(input.geographies.map((g) => g.trim()).filter(Boolean))];
  const cats = [...new Set(input.categories.map((c) => c.trim().toLowerCase()).filter(Boolean))];
  const sources = [...new Set(input.sources.map((s) => s.trim()).filter(Boolean))];
  if (!geos.length || !cats.length || !sources.length)
    throw new Error("Geography, category and source are all required.");
  const count = geos.length * cats.length * sources.length;
  if (count > maxPartitions)
    throw new Error(`Plan has ${count} partitions (cap ${maxPartitions}) — narrow the geography or categories, or split into multiple jobs.`);
  const partitions: JobPartition[] = [];
  for (const geography of geos) for (const category of cats) for (const source of sources) {
    const key = stableKey(`${geography}|${category}|${source}|${TAXONOMY_VERSION}`);
    partitions.push({ stepId: `step-${key}`, geography, category, source, idempotencyKey: `leadjob-${key}` });
  }
  const BASE_CATEGORIES = new Set(["dentist","restaurant","cafe","hotel","pharmacy","clinic","gym","salon","plumber","electrician","lawyer","car dealer","school","bank","real estate","travel agency","bakery","bar","supermarket","car repair","vet","florist","bookstore","optician","accountant","architect","software","business"]);
  const unmapped = cats.filter((c) => !isTaxonomyNiche(c) && !BASE_CATEGORIES.has(c));
  return {
    taxonomyVersion: TAXONOMY_VERSION,
    partitions,
    partitionCount: count,
    maxRecords: input.maxRecords,
    coverage: { requested: cats.length, matched: cats.length - unmapped.length, unmapped },
  };
}

export function taxonomyCoverage(): { version: string; entries: number; withOsmTags: number } {
  return { version: TAXONOMY_VERSION, entries: TAXONOMY.length, withOsmTags: TAXONOMY.filter((t) => t.tags.length).length };
}

// ---- Normalization + deterministic dedupe + provenance --------------
export interface RawLead {
  company: string;
  website?: string; phone?: string; email?: string; address?: string;
  sourceName: string; sourceUrl?: string; sourceRecordId?: string;
  industry?: string; location?: string;
}
export function normalizeName(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
export function normalizeDomain(url?: string): string {
  if (!url) return "";
  try { return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, ""); }
  catch { return ""; }
}
export function normalizePhone(p?: string): string {
  return (p || "").replace(/[^\d]/g, "").replace(/^00/, "");
}

export interface DedupedLead extends RawLead {
  duplicateGroupId: string;
  provenance: { source: string; sourceUrl: string | null; sourceRecordId: string | null; retrievedAt: string; attribution: string };
}

export function dedupeLeads(rows: RawLead[], retrievedAt = new Date().toISOString()): { leads: DedupedLead[]; duplicatesRemoved: number; mergeHistory: { kept: string; merged: string; key: string }[] } {
  const seen = new Map<string, DedupedLead>();
  const mergeHistory: { kept: string; merged: string; key: string }[] = [];
  let duplicatesRemoved = 0;
  for (const row of rows) {
    const keys = [
      row.sourceRecordId ? `src:${row.sourceName}:${row.sourceRecordId}` : "",
      normalizeDomain(row.website) ? `dom:${normalizeDomain(row.website)}` : "",
      normalizePhone(row.phone).length >= 7 ? `tel:${normalizePhone(row.phone)}` : "",
      `name:${normalizeName(row.company)}|${normalizeName(row.address || row.location || "")}`,
    ].filter(Boolean);
    const hitKey = keys.find((k) => seen.has(k));
    if (hitKey) {
      duplicatesRemoved++;
      mergeHistory.push({ kept: seen.get(hitKey)!.company, merged: row.company, key: hitKey.split(":")[0] });
      continue; // original source record is preserved in merge history, never silently merged away
    }
    const lead: DedupedLead = {
      ...row,
      duplicateGroupId: `dup-${stableKey(keys[0])}`,
      provenance: {
        source: row.sourceName,
        sourceUrl: row.sourceUrl ?? null,
        sourceRecordId: row.sourceRecordId ?? null,
        retrievedAt,
        attribution: row.sourceName.startsWith("OpenStreetMap")
          ? "© OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright)"
          : row.sourceName,
      },
    };
    for (const k of keys) seen.set(k, lead);
    seen.set(`__lead__${lead.duplicateGroupId}`, lead);
  }
  const leads = [...new Set([...seen.values()])];
  return { leads, duplicatesRemoved, mergeHistory };
}

/** Suppression / opt-out: a suppressed domain, email or phone never
 *  re-enters results or exports. */
export function applySuppression<T extends RawLead>(rows: T[], suppressed: { domains?: string[]; emails?: string[]; phones?: string[] }): { kept: T[]; removed: number } {
  const doms = new Set((suppressed.domains ?? []).map((d) => normalizeDomain(d)));
  const emails = new Set((suppressed.emails ?? []).map((e) => e.toLowerCase().trim()));
  const phones = new Set((suppressed.phones ?? []).map((p) => normalizePhone(p)));
  const kept = rows.filter((r) =>
    !doms.has(normalizeDomain(r.website)) &&
    !(r.email && emails.has(r.email.toLowerCase().trim())) &&
    !(r.phone && phones.has(normalizePhone(r.phone))),
  );
  return { kept, removed: rows.length - kept.length };
}

/** AI enrichment guard: an AI-proposed contact field is accepted only
 *  if the exact value already appears in source evidence. AI can
 *  classify and clean — it can never invent contact data. */
export function aiFieldAllowed(field: string, proposed: string, evidence: string): boolean {
  if (!["email", "phone", "website", "address", "company"].includes(field)) return true; // classification/labels
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9@.]/g, "");
  return norm(evidence).includes(norm(proposed)) && norm(proposed).length >= 4;
}
