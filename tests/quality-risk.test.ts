import test from "node:test";import assert from "node:assert/strict";
import {corroborateLeads,qualityGrade} from "../lib/engine/quality.ts";
import {maskIp,riskLevel,summarizeKinds} from "../lib/security/risk.ts";
const base={industry:"dentist",location:"Dubai",size:"",description:"Real",score:80};
test("corroboration merges duplicates, fills missing, grades",()=>{
 const out=corroborateLeads([
  {...base,company:"ABC Dental",website:"abcdental.com",phone:"+971 50 123 4567",sourceName:"OpenStreetMap"},
  {...base,company:"ABC Dental LLC",website:"https://www.abcdental.com",email:"info@abcdental.com",sourceName:"Overture Maps"}]);
 assert.equal(out.length,1);assert.equal(out[0].email,"info@abcdental.com");
 assert.ok(out[0].qualityFlags?.includes("multi-source-corroborated"));
 assert.equal(qualityGrade(90),"A");});
test("different businesses stay separate",()=>{
 assert.equal(corroborateLeads([{...base,company:"A",website:"a.com"},{...base,company:"B",website:"b.com"}]).length,2)});
test("ip masking + risk",()=>{assert.equal(maskIp("203.0.113.9"),"203.0.x.x");
 assert.equal(riskLevel({events24h:0,blocked:false}),"low");
 assert.equal(riskLevel({events24h:40,blocked:false}),"high");
 assert.deepEqual(summarizeKinds([{kind:"a"},{kind:"a"}]),{a:2})});
