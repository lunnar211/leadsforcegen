# Backend stack — LeadsForceGen (2026-12-20 audit)

All integrations are env-gated: unset env = feature off, site unchanged.
No secrets in code/chat; owner pastes keys only in Vercel/Supabase.

## Payments — Dodo Payments (NEW, env-gated)
Merchant of record (Nepal accepted). No monthly fee, per-sale fees —
not free. `lib/payments/dodo.ts` + `/api/payments/dodo/checkout` +
`/api/payments/dodo/webhook`: signed-in checkout, server-side product,
Pro only from signature-verified `payment.succeeded`/
`subscription.renewed` matching our product + >= $19 USD, deduped via
`webhook_events` + UNIQUE `payments.gateway_payment_id`.
Owner taps: (1) run `supabase/dodo-payments.sql` in Supabase SQL editor;
(2) Dodo dashboard: $19/mo Pro product, API key, webhook
`https://leadsforcegen.vercel.app/api/payments/dodo/webhook`;
(3) Vercel env `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY`,
`DODO_PRODUCT_PRO`; redeploy; test-mode payment first.
Existing Lemon/Paddle/Binance/manual/Razorpay/Stripe unchanged.

## Analytics — PostHog (NEW, env-gated)
Pageview-only capture API, consent-gated (cookie banner), DNT
respected, memory-only id, no autocapture/recording/identify/query
strings. Owner tap: create PostHog project, set
`NEXT_PUBLIC_POSTHOG_KEY` (+ `NEXT_PUBLIC_POSTHOG_HOST` if EU) in
Vercel, redeploy. Free tier has event limits — pageview-only keeps
volume low. Privacy page + banner copy updated.

## Database — Neon: deferred, Supabase stays
Supabase provides Auth + RLS + profiles/payments; Neon is plain
Postgres and cannot replace that. Moving only tables would split
auth/RLS from data for no gain. Revisit only for a separate
analytics/queue database (then: pooled `DATABASE_URL` +
direct migration URL, server-only).

## Cloudflare — deferred with reason
Turnstile: signup/login are Supabase Auth; adding Turnstile needs
Supabase captcha config + widget on both forms (owner widget tap) —
worth doing if bot signups appear; not added blind. R2: no user-file
storage need today (exports are generated downloads). Workers AI:
Groq/Gemini chain already covers AI; another provider adds key/cost
surface. Revisit per need.

## GitHub / OpenCode
CI (`.github/workflows/ci.yml`): npm ci, tests, lint, tsc, build —
no secrets. `opencode.json` points OpenCode at this doc + AGENTS.md.

## DB matrix (2026-12-20)
| Role | Provider | Status |
|---|---|---|
| Auth + RLS + profiles/payments/places | Supabase (primary) | live in code |
| City-packs fan-out | 2nd Supabase project | env-gated, live in code |
| Analytics/standby Postgres | Neon | reserved, NOT wired |
Neon activation (exact, when a real need exists — e.g. analytics
events outgrow Supabase free tier): create Neon project, run
`create table analytics_events (id bigint generated always as
identity primary key, event text not null, path text, created_at
timestamptz not null default now());`, set pooled
`NEON_DATABASE_URL` in Vercel, add a server-only writer (no PII,
path-only like PostHog). Until then `/api/health` reports
`neonAnalytics:false` and nothing connects — duplicating Supabase
tables into Neon without a reader would be dead weight + drift risk.
No live data is migrated by this change.
