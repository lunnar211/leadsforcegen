import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { requireAdminMutation, requireAdminSession, serviceClient } from "@/lib/adminDb";
import { maskIp, riskLevel, summarizeKinds } from "@/lib/security/risk";
import { isDisposableEmail } from "@/lib/auth/disposable";
// Owner-only security centre. IPs are masked + hashed for display;
// raw IP never leaves the server. Unblock uses the hash lookup.
const hash=(ip:string)=>createHash("sha256").update(ip).digest("hex").slice(0,16);
export async function GET(){
 if(!(await requireAdminSession()))return NextResponse.json({ok:false,error:"Admin session required."},{status:403});
 const db=serviceClient(); if(!db)return NextResponse.json({ok:false,error:"Supabase is not configured."},{status:503});
 const since=new Date(Date.now()-86400000).toISOString();
 const [blocks,events,profiles,places]=await Promise.all([
  db.from("ip_blocks").select("ip,blocked_until,reason,created_at").gt("blocked_until",new Date().toISOString()).order("blocked_until").limit(100),
  db.from("ip_abuse_events").select("ip,kind,created_at").gte("created_at",since).order("created_at",{ascending:false}).limit(500),
  db.from("profiles").select("email,is_active").limit(2000),
  db.from("places").select("id",{count:"exact",head:true}),
 ]);
 const ev=events.data||[]; const byIp=new Map<string,number>();
 for(const e of ev)byIp.set(e.ip,(byIp.get(e.ip)||0)+1);
 const blockRows=(blocks.data||[]).map(b=>({id:hash(b.ip),maskedIp:maskIp(b.ip),blockedUntil:b.blocked_until,reason:b.reason,events24h:byIp.get(b.ip)||0,risk:riskLevel({events24h:byIp.get(b.ip)||0,blocked:true})}));
 const disposable=(profiles.data||[]).filter(p=>p.email&&isDisposableEmail(p.email));
 return NextResponse.json({ok:true,data:{
  activeBlocks:blockRows,
  events24h:ev.length, kinds:summarizeKinds(ev),
  uniqueIps24h:byIp.size,
  disposableUsers:disposable.length,
  disposableActive:disposable.filter(p=>p.is_active).length,
  placesTotal:places.count??null,
  tablesReady:{blocks:!blocks.error,events:!events.error},
  policy:"Temp-mail signups blocked at signup. Cookie consent: analytics only after Accept; Decline never breaks search/checkout. IP blocks auto-expire in 24h; masked IPs only.",
 }});
}
export async function POST(req:Request){
 if(!(await requireAdminMutation(req)))return NextResponse.json({ok:false,error:"Admin session + same-origin required."},{status:403});
 const db=serviceClient(); if(!db)return NextResponse.json({ok:false,error:"Supabase is not configured."},{status:503});
 const body=await req.json().catch(()=>({}));
 if(body.action!=="unblock"||typeof body.id!=="string")return NextResponse.json({ok:false,error:"Unknown action."},{status:400});
 const {data}=await db.from("ip_blocks").select("ip").limit(500);
 const row=(data||[]).find(r=>hash(r.ip)===body.id);
 if(!row)return NextResponse.json({ok:false,error:"Block not found (may have expired)."},{status:404});
 const {error}=await db.from("ip_blocks").delete().eq("ip",row.ip);
 if(error)return NextResponse.json({ok:false,error:"Unblock failed."},{status:500});
 return NextResponse.json({ok:true});
}
