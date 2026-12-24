// Lawful multi-source corroboration for PUBLIC business listings.
// Inspired only by the generic idea of cross-checking independent
// sources. No face recognition, no social scraping, no person search:
// inputs are business listings the engine already obtained lawfully
// (OSM/Overture/own website). Merges duplicates, keeps provenance.
import type { Lead } from "@/lib/types";
const norm=(s="")=>s.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const domain=(s="")=>s.toLowerCase().replace(/^https?:\/\//,"").replace(/^www\./,"").split("/")[0];
const phoneKey=(s="")=>s.replace(/\D/g,"").slice(-10);
export function leadIdentityKeys(l:Lead):string[]{
 const k:string[]=[]; const d=domain(l.website||""); if(d&&d!=="example.com")k.push(`d:${d}`);
 const p=phoneKey(l.phone||""); if(p.length>=7)k.push(`p:${p}`);
 const n=norm(l.company),loc=norm(l.location||"").split(" ").slice(0,3).join(" ");
 if(n)k.push(`n:${n}|${loc}`); return k;
}
export function qualityGrade(score:number){return score>=85?"A":score>=70?"B":score>=50?"C":"D"}
export function corroborateLeads(input:Lead[]):Lead[]{
 const byKey=new Map<string,Lead&{sources?:string[]}>();
 const out:(Lead&{sources?:string[]})[]=[];
 for(const lead of input){
  const keys=leadIdentityKeys(lead);
  const existing=keys.map(k=>byKey.get(k)).find(Boolean);
  if(!existing){
   const copy={...lead,sources:lead.sourceName?[lead.sourceName]:[]};
   out.push(copy); keys.forEach(k=>byKey.set(k,copy)); continue;
  }
  // Fill only missing fields; never overwrite published contact with another.
  for(const f of ["email","phone","address","website","hours","sourceUrl"] as const)
   if(!existing[f]&&lead[f]) (existing as Record<string,unknown>)[f]=lead[f];
  if(existing.lat==null&&lead.lat!=null){existing.lat=lead.lat;existing.lon=lead.lon}
  existing.socials=[...new Set([...(existing.socials||[]),...(lead.socials||[])])];
  if(lead.sourceName&&!existing.sources!.includes(lead.sourceName))existing.sources!.push(lead.sourceName);
  existing.score=Math.min(100,Math.max(existing.score,lead.score)+5);
  keys.forEach(k=>byKey.set(k,existing));
 }
 return out.map(l=>({...l,
  qualityFlags:[...new Set([...(l.qualityFlags||[]),
   ...((l.sources?.length||0)>1?["multi-source-corroborated"]:[]),
   `quality-${qualityGrade(l.score).toLowerCase()}`])],
  description:(l.sources&&l.sources.length>1)
   ?`${l.description} Corroborated by ${l.sources.length} public sources (${l.sources.join(", ")}).`
   :l.description,
 })).sort((a,b)=>b.score-a.score);
}
