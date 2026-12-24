// Privacy-safe abuse risk: velocity + failed attempts + disposable
// email only. No fingerprinting, no VPN guessing, no raw IP display.
export function maskIp(ip:string):string{
 const v=(ip||"").trim(); if(!v||v==="unknown")return "unknown";
 if(v.includes(":"))return v.split(":").slice(0,2).join(":")+"::/64";
 const p=v.split("."); return p.length===4?`${p[0]}.${p[1]}.x.x`:v.slice(0,4)+"…";
}
export type RiskSignals={events24h:number;blocked:boolean;disposableUsers?:number};
export function riskLevel(s:RiskSignals):"low"|"watch"|"high"{
 if(s.blocked||s.events24h>=30)return "high";
 if(s.events24h>=10||(s.disposableUsers||0)>0)return "watch";
 return "low";
}
export function summarizeKinds(rows:{kind:string}[]){
 const m:Record<string,number>={}; for(const r of rows)m[r.kind]=(m[r.kind]||0)+1; return m;
}
