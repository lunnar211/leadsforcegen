# LeadsForceGen audit — 2026-12-17 (master prompt)
Evidence-based; unverified items marked. Live diag report supplied by owner:
Nominatim 200/1, Overpass DE 406, Kumi 200/0, private.coffee 200/0,
NCHC fetch failed, maps.mail.ru 200/5 ~9s, OSM map.json 200/9292,
Groq key+gen OK, Gemini key 200 but generation 404, CSE configured
untested, Brave unconfigured, search_cache reachable ~813ms.

| Area | Expected | Observed | Severity | Fix | Verify |
|---|---|---|---|---|---|
| Overpass | sequential, fair-use, actionable errors | all mirrors raced in parallel; 406 body hidden | High | registry + sequential + circuit breaker + 406 snippet/cooldown (lib/engine/overpass.ts) | tests + diag |
| Zero results | EMPTY_RESULT coverage | treated as failure ("overpass empty" throw) | Med | health model separates coverage | tests |
| NCHC | disabled until verified | raced despite fetch failure | Med | enabled:false in registry | diag shows DISABLED |
| maps.mail.ru | emergency only | raced equally | Med | emergencyOnly, last priority, DEGRADED >5s | diag |
| Gemini | discovery before generation | hardcoded chain; key 200/gen 404 read confusingly | High | lib/engine/gemini.ts discovery+pick; healthy only after real generation | tests + diag |
| CSE/Brave | CONFIGURED_UNVERIFIED / UNCONFIGURED | plain text "configured/not set" | Low | explicit statuses in diag | diag |
| Health UI | real backend status | OK/FAILING only | Med | status badges + recommended action | admin page |
| Jobs | bounded async partitions, checkpoints | synchronous search only | High | planner/state machine/dedupe in lib/engine/leadJobs.ts; durable tables in supabase/lead-jobs.sql (OWNER-RUN, unverified until run) | tests; SQL run pending |
| Taxonomy | versioned + coverage | 332-entry taxonomy, no version | Low | TAXONOMY_VERSION + coverage in diag/plan | diag |
| Dedupe/provenance | deterministic + attribution | ad-hoc Sets in search | Med | dedupeLeads/applySuppression/aiFieldAllowed + ODbL attribution | tests |
| Authenticated leads matrix | owner login test | not run (no credentials here) | — | UNVERIFIED, owner tap | owner |
