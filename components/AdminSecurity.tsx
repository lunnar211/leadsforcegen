"use client";
import { useCallback, useEffect, useState } from "react";
type Block={id:string;maskedIp:string;blockedUntil:string;reason:string;events24h:number;risk:string};
type Data={activeBlocks:Block[];events24h:number;kinds:Record<string,number>;uniqueIps24h:number;disposableUsers:number;disposableActive:number;placesTotal:number|null;tablesReady:{blocks:boolean;events:boolean};policy:string};
export default function AdminSecurity(){
 const [d,setD]=useState<Data|null>(null);const [msg,setMsg]=useState("Loading security centre…");
 const load=useCallback(async()=>{try{const r=await fetch("/api/admin/security");const j=await r.json();
  if(j.ok){setD(j.data);setMsg("")}else setMsg(j.error||"Unavailable.")}catch{setMsg("Network error.")}},[]);
 useEffect(()=>{(async()=>{await load()})()},[load]);
 async function unblock(id:string){const r=await fetch("/api/admin/security",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"unblock",id})});
  const j=await r.json().catch(()=>({}));setMsg(j.ok?"Unblocked.":"Unblock failed.");void load()}
 if(!d)return <section className="card p-5"><h3 className="font-semibold text-fg">Security & data quality</h3><p className="mt-2 text-sm text-muted">{msg}</p></section>;
 const cards:[string,string|number][]=[["Active IP blocks",d.activeBlocks.length],["Abuse events 24h",d.events24h],["Unique IPs 24h",d.uniqueIps24h],["Temp-mail users",`${d.disposableUsers} (${d.disposableActive} active)`],["Places database",d.placesTotal==null?"—":d.placesTotal.toLocaleString()]];
 return <section aria-label="Security and data quality">
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{cards.map(([k,v])=><div key={k} className="card p-4"><p className="text-xs font-bold uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-2xl font-extrabold text-fg">{v}</p></div>)}</div>
  <div className="card mt-4 p-5"><h3 className="font-semibold text-fg">Bot / fake-user defence</h3>
   <p className="mt-1 text-sm text-muted">{d.policy}</p>
   <p className="mt-2 text-sm text-muted">Events by type: {Object.keys(d.kinds).length?Object.entries(d.kinds).map(([k,v])=>`${k} ${v}`).join(" · "):"none in 24h"}</p>
   {!d.tablesReady.blocks&&<p className="mt-2 text-sm text-muted">IP block tables not applied yet — protection fails open until supabase/ip-blocks.sql is run.</p>}
   {msg&&<p className="mt-2 text-sm text-fg" role="status">{msg}</p>}
   {d.activeBlocks.length===0?<p className="mt-3 text-sm text-muted">No active IP blocks. Good.</p>:
   <ul className="mt-3 space-y-2">{d.activeBlocks.map(b=><li key={b.id} className="flex flex-wrap items-center gap-3 border-t border-border pt-2 text-sm">
    <span className="font-mono font-semibold text-fg">{b.maskedIp}</span><span className="text-muted">{b.reason} · {b.events24h} events · until {String(b.blockedUntil).slice(0,16).replace("T"," ")}</span>
    <button className="btn-ghost ml-auto px-3 py-1 text-xs" onClick={()=>void unblock(b.id)}>Unblock</button></li>)}</ul>}
  </div>
  <div className="card mt-4 p-5"><h3 className="font-semibold text-fg">Genuine data engine</h3>
   <p className="mt-1 text-sm text-muted">Public business data only: OpenStreetMap, Overture Maps, and contacts a business publishes on its own website. Duplicates are merged and multi-source corroborated leads get a quality grade (A–D). No social scraping, no face recognition, no person search, no invented contacts.</p></div>
 </section>;
}
