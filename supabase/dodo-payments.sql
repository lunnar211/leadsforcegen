-- Dodo Payments gateway support (apply in the MAIN Supabase project's
-- SQL editor BEFORE enabling Dodo env vars in Vercel).
-- Adds 'dodo' to payments.gateway CHECK so verified Dodo payments can
-- be recorded (recordPayment + Pro activation). Idempotent.
-- Owner checklist:
--   1. Dodo dashboard: create $19/mo "LeadsForceGen Pro" product,
--      copy its product id; Developer -> API keys + Webhooks.
--   2. Webhook URL: https://leadsforcegen.vercel.app/api/payments/dodo/webhook
--      (subscribe payment.succeeded + subscription.renewed).
--   3. Vercel Production env (sensitive): DODO_PAYMENTS_API_KEY,
--      DODO_PAYMENTS_WEBHOOK_KEY, DODO_PRODUCT_PRO. Redeploy after.
--   4. Run this SQL, then test with a Dodo test-mode payment first.
do $$
begin
  if exists (select 1 from pg_constraint where conname='payments_gateway_check' and conrelid='public.payments'::regclass) then
    alter table public.payments drop constraint payments_gateway_check;
  end if;
end $$;
alter table public.payments add constraint payments_gateway_check
  check (gateway in ('razorpay','stripe','manual','lemonsqueezy','paddle','binance','dodo'));
