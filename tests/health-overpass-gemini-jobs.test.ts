// Master-prompt regression tests (2026-12-17): health model,
// Overpass registry/circuit/sequential behaviour, Gemini discovery,
// job planning bounds, dedupe/provenance/suppression, AI guard.
// All fetch stubbed — no live provider is contacted.
import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyHttp, safeSnippet } from "../lib/engine/health.ts";
import { queryOverpass, resetBreakers, OVERPASS_REGISTRY, parseOverpassBody } from "../lib/engine/overpass.ts";
import { parseGeminiModels, pickGeminiModel, resetGeminiDiscoveryCache } from "../lib/engine/gemini.ts";
import { planLeadJob, canTransition, dedupeLeads, applySuppression, aiFieldAllowed } from "../lib/engine/leadJobs.ts";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; resetBreakers(); resetGeminiDiscoveryCache(); delete process.env.OVERPASS_URL; });

function resp(status: number, body: unknown, isText = false) {
  return {
    ok: status >= 200 && status < 300, status,
    json: async () => body,
    text: async () => (isText ? String(body) : JSON.stringify(body)),
  };
}

describe("health model", () => {
  it("200 + zero elements is EMPTY_RESULT, not failure", () => {
    assert.equal(classifyHttp({ httpStatus: 200, latencyMs: 300, validJson: true, elementCount: 0 }).status, "EMPTY_RESULT");
  });
  it("200 + invalid JSON is INVALID_RESPONSE", () => {
    assert.equal(classifyHttp({ httpStatus: 200, latencyMs: 300, validJson: false }).status, "INVALID_RESPONSE");
  });
  it("slow success is DEGRADED; 406/429/404/auth classified", () => {
    assert.equal(classifyHttp({ httpStatus: 200, latencyMs: 9000, validJson: true, elementCount: 5 }).status, "DEGRADED");
    assert.equal(classifyHttp({ httpStatus: 406, latencyMs: 100 }).status, "FAILING");
    assert.equal(classifyHttp({ httpStatus: 429, latencyMs: 100 }).status, "RATE_LIMITED");
    assert.equal(classifyHttp({ httpStatus: 404, latencyMs: 100 }).status, "MODEL_UNAVAILABLE");
    assert.equal(classifyHttp({ httpStatus: 403, latencyMs: 100 }).status, "AUTHENTICATION_FAILED");
    assert.equal(classifyHttp({ httpStatus: null, latencyMs: 100, networkError: true }).status, "UNAVAILABLE");
  });
  it("safeSnippet redacts secrets", () => {
    assert.ok(!safeSnippet("api_key=abc123 token: xyz").includes("abc123"));
  });
});

describe("overpass registry", () => {
  it("verified-broken mirrors disabled, mail.ru primary with 15s timeout", () => {
    // 2026-12-17 live verification: de = nginx 406 IP block,
    // kumi/private = osm3s_osm_base runtime error, nchc = timeout.
    for (const id of ["overpass-de", "overpass-kumi", "overpass-private-coffee", "overpass-nchc"])
      assert.equal(OVERPASS_REGISTRY.find((e) => e.id === id)?.enabled, false, id);
    const mail = OVERPASS_REGISTRY.find((e) => e.id === "overpass-mail-ru");
    assert.equal(mail?.enabled, true);
    assert.equal(mail?.timeoutMs, 15000);
    assert.ok(OVERPASS_REGISTRY[0].url.includes("maps.mail.ru"));
  });
  it("XHTML runtime-error body is provider outage, not 0 elements", async () => {
    const xhtml = '<?xml version="1.0"?><html><body><p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 2 No such file or directory /opt/osm/db//osm3s_osm_base Unix_Socket::7 </p></body></html>';
    assert.ok(parseOverpassBody(xhtml).runtimeError?.includes("runtime error"));
    assert.equal(parseOverpassBody('{"elements":[]}').elements?.length, 0);
    assert.ok(parseOverpassBody('{"elements":[],"remark":"runtime error: Query timed out"}').runtimeError);
    globalThis.fetch = (async () => resp(200, xhtml, true)) as typeof fetch;
    const r = await queryOverpass("ql", { envUrl: "https://mirror.example/api/interpreter" });
    assert.equal(r.attempts[0].status, "UNAVAILABLE");
    assert.equal(r.attempts[0].elementCount, null);
    assert.ok(r.attempts[0].detail.includes("runtime error"));
  });
  it("504 retried once on same endpoint, then serves", async () => {
    let n = 0;
    globalThis.fetch = (async () => (++n === 1 ? resp(504, "504 Gateway Time-out", true) : resp(200, { elements: [{ id: 7 }] }))) as typeof fetch;
    const r = await queryOverpass("ql", { envUrl: "https://mirror.example/api/interpreter" });
    assert.equal(r.elements.length, 1);
    assert.equal(n, 2);
  });
  it("406 body inspected, endpoint cooled down, next endpoint serves sequentially", async () => {
    const order: string[] = [];
    globalThis.fetch = (async (url: string) => {
      order.push(new URL(url).hostname);
      if (url.includes("overpass-api.de")) return resp(406, "<html>406 Not Acceptable nginx</html>", true);
      return resp(200, { elements: [{ id: 1, type: "node" }] });
    }) as typeof fetch;
    const env = { envUrl: "https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter" };
    const r = await queryOverpass("ql", env);
    assert.equal(r.elements.length, 1);
    assert.equal(r.attempts[0].status, "FAILING");
    assert.ok(r.attempts[0].detail.includes("406"));
    assert.deepEqual(order, ["overpass-api.de", "overpass.kumi.systems"]); // sequential, not raced
    // Second call: de is in cooldown and skipped without a fetch.
    order.length = 0;
    const r2 = await queryOverpass("ql", env);
    assert.equal(r2.attempts[0].status, "RATE_LIMITED");
    assert.ok(!order.includes("overpass-api.de"));
  });
  it("zero elements = EMPTY_RESULT and tries next mirror", async () => {
    let n = 0;
    globalThis.fetch = (async () => (++n === 1 ? resp(200, { elements: [] }) : resp(200, { elements: [{ id: 2 }] }))) as typeof fetch;
    const r = await queryOverpass("ql", { envUrl: "https://a.example/api,https://b.example/api" });
    assert.equal(r.attempts[0].status, "EMPTY_RESULT");
    assert.equal(r.elements.length, 1);
  });
  it("invalid JSON and network failure classified, bounded attempts", async () => {
    globalThis.fetch = (async () => { throw new Error("fetch failed"); }) as typeof fetch;
    const r = await queryOverpass("ql", { maxAttempts: 2 });
    assert.equal(r.elements.length, 0);
    assert.ok(r.attempts.every((a) => ["UNAVAILABLE", "DISABLED"].includes(a.status)));
  });
});

describe("gemini discovery", () => {
  const models = parseGeminiModels({ models: [
    { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
    { name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] },
    { name: "models/gemini-2.0-flash", supportedGenerationMethods: ["generateContent"] },
  ] });
  it("parses and filters generateContent only", () => {
    assert.equal(pickGeminiModel(models, "gemini-2.0-flash"), "gemini-2.0-flash");
    assert.equal(pickGeminiModel(models, "retired-model-404"), "gemini-2.5-flash");
    assert.equal(pickGeminiModel(parseGeminiModels({ models: [] })), null);
  });
});

describe("lead jobs", () => {
  it("bounded plan with coverage + idempotency keys", () => {
    const plan = planLeadJob({ geographies: ["Dubai", "London"], categories: ["dentist", "underwater basket weaving"], sources: ["osm"], maxRecords: 500 });
    assert.equal(plan.partitionCount, 4);
    assert.equal(plan.coverage.unmapped.length, 1);
    assert.ok(plan.partitions.every((p) => p.idempotencyKey.startsWith("leadjob-")));
  });
  it("unbounded / oversized jobs refused", () => {
    assert.throws(() => planLeadJob({ geographies: ["X"], categories: ["dentist"], sources: ["osm"], maxRecords: 0 }));
    assert.throws(() => planLeadJob({ geographies: Array(30).fill("X").map((_, i) => `c${i}`), categories: Array(30).fill("dentist").map((_, i) => `k${i}`), sources: ["osm"], maxRecords: 10 }));
  });
  it("state machine rejects illegal jumps, allows pause/resume", () => {
    assert.equal(canTransition("PLANNED", "COMPLETED"), false);
    assert.equal(canTransition("COLLECTING", "PAUSED"), true);
    assert.equal(canTransition("PAUSED", "QUEUED"), true);
  });
  it("deterministic dedupe + provenance + suppression + AI guard", () => {
    const { leads, duplicatesRemoved } = dedupeLeads([
      { company: "Acme Dental", website: "https://www.acme.example", sourceName: "OpenStreetMap (Overpass)", sourceRecordId: "node/1" },
      { company: "Acme Dental LLC", website: "https://acme.example/contact", sourceName: "OpenStreetMap (Overpass)" },
      { company: "Beta Clinic", website: "https://beta.example", sourceName: "Overture Maps" },
    ], "2026-12-17T00:00:00Z");
    assert.equal(leads.length, 2);
    assert.equal(duplicatesRemoved, 1);
    assert.ok(leads[0].provenance.attribution.includes("ODbL"));
    const sup = applySuppression(leads, { domains: ["beta.example"] });
    assert.equal(sup.kept.length, 1);
    assert.equal(aiFieldAllowed("email", "invented@nowhere.example", "Acme Dental, Dubai"), false);
    assert.equal(aiFieldAllowed("email", "info@acme.example", "Contact info@acme.example today"), true);
    assert.equal(aiFieldAllowed("category", "dentist", ""), true);
  });
});
