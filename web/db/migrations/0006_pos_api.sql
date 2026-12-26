-- POS API (module I): test tickets, and tenant isolation for the API's own tables.

-- A ticket created with a test API key. It never rings a phone, never shows on
-- the shop's screens, and does not take a real order number: test and live
-- tickets have separate number spaces, so a POS integration testing with
-- order "42" cannot block the cashier's real order 42 that day.
alter table tickets add column is_test boolean not null default false;

drop index tickets_number_per_day;
create unique index tickets_number_per_day
  on tickets (branch_id, business_date, number, is_test)
  where status <> 'cancelled';

-- api_idempotency and api_rate were keyed by api_key_id only, without row
-- level security. Give them the owning establishment and the same RLS as every
-- other tenant table. Both only hold short-lived data and no API wrote to them
-- before this migration, so they are emptied rather than backfilled.
alter table api_keys add constraint api_keys_establishment_id_id_key unique (establishment_id, id);

delete from api_idempotency;
alter table api_idempotency drop constraint api_idempotency_api_key_id_fkey;
alter table api_idempotency add column establishment_id uuid not null;
alter table api_idempotency
  add constraint api_idempotency_key_fkey foreign key (establishment_id, api_key_id)
  references api_keys (establishment_id, id) on delete cascade;
alter table api_idempotency enable row level security;
alter table api_idempotency force row level security;
create policy tenant_isolation on api_idempotency
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

delete from api_rate;
alter table api_rate drop constraint api_rate_api_key_id_fkey;
alter table api_rate add column establishment_id uuid not null;
alter table api_rate
  add constraint api_rate_key_fkey foreign key (establishment_id, api_key_id)
  references api_keys (establishment_id, id) on delete cascade;
alter table api_rate enable row level security;
alter table api_rate force row level security;
create policy tenant_isolation on api_rate
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

-- The worker deletes expired idempotency records and old rate windows.
create policy worker_cleanup on api_idempotency for all to nidaa_worker using (true);
create policy worker_cleanup on api_rate for all to nidaa_worker using (true);
grant select, delete on api_idempotency, api_rate to nidaa_worker;
