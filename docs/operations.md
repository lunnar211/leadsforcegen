# Operations
- Diagnostics: Admin -> System health -> Run diagnostics
  (/api/admin/diag, owner-only). Statuses: HEALTHY, DEGRADED (>5s),
  EMPTY_RESULT (coverage), CONFIGURED_UNVERIFIED, UNCONFIGURED,
  RATE_LIMITED, UNAVAILABLE, AUTHENTICATION_FAILED,
  MODEL_UNAVAILABLE, INVALID_RESPONSE, FAILING, DISABLED.
- Overpass: registry in lib/engine/overpass.ts; OVERPASS_URL env
  overrides. 406 cools an endpoint 10 min; 3 failures -> 5 min.
  NCHC disabled until verified. mail.ru emergency-only.
- Gemini: discovery cached 1h; GEMINI_MODEL optional. Key valid !=
  generation healthy; diag proves a real tiny generation.
- Env names: GROQ_API_KEY, GEMINI_API_KEY, GEMINI_MODEL,
  GOOGLE_CSE_API_KEY, GOOGLE_CSE_CX, BRAVE_SEARCH_API_KEY,
  OVERPASS_URL, SUPABASE_* (service role server-only).
- Owner-run SQL: supabase/lead-jobs.sql (durable jobs + provider
  health). Rollback: revert the deploy commit; SQL tables are additive.
- Tests: npm test (fixtures only, no live providers).
