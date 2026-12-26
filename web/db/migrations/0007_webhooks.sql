-- POS webhooks (module I5): signed notifications to the establishment's own
-- server when a ticket becomes ready, is seen, handed over or cancelled.

-- Where to send. The signing secret is not stored: it is derived on the server
-- from WEBHOOK_SECRET_KEY, the endpoint id and secret_version, shown to the
-- owner once, and changed by bumping the version.
create table webhook_endpoints (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  url               text not null check (url ~ '^https://' and length(url) <= 500),
  -- Test endpoints receive events of test tickets only, live endpoints of live tickets only.
  is_test           boolean not null default false,
  secret_version    smallint not null default 1 check (secret_version > 0),
  created_at        timestamptz not null default now(),
  disabled_at       timestamptz,
  unique (establishment_id, id)
);

-- One row per event per endpoint: the outbox the worker delivers from. Written
-- in the same transaction as the ticket change; delivered at least once, so
-- receivers deduplicate by the row id (sent as the event id).
create table webhook_deliveries (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null,
  endpoint_id       uuid not null,
  event_type        text not null
                    check (event_type in ('ticket.ready', 'ticket.seen', 'ticket.handed_over', 'ticket.cancelled')),
  payload           jsonb not null,
  created_at        timestamptz not null default now(),
  next_attempt_at   timestamptz not null default now(),
  attempts          smallint not null default 0,
  locked_until      timestamptz,
  delivered_at      timestamptz,
  failed_at         timestamptz,
  last_status       smallint,
  last_error        text check (last_error is null or length(last_error) <= 300),
  foreign key (establishment_id, endpoint_id) references webhook_endpoints (establishment_id, id) on delete cascade
);
create index webhook_deliveries_due on webhook_deliveries (next_attempt_at)
  where delivered_at is null and failed_at is null;
create index webhook_deliveries_endpoint on webhook_deliveries (endpoint_id, created_at desc);

alter table webhook_endpoints enable row level security;
alter table webhook_endpoints force row level security;
create policy tenant_isolation on webhook_endpoints
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table webhook_deliveries enable row level security;
alter table webhook_deliveries force row level security;
create policy tenant_isolation on webhook_deliveries
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

-- The worker reads endpoints and claims, updates and prunes deliveries across establishments.
create policy worker_read on webhook_endpoints for select to nidaa_worker using (true);
create policy worker_all on webhook_deliveries for all to nidaa_worker using (true) with check (true);

grant select, insert, update on webhook_endpoints to nidaa_app;
grant select, insert on webhook_deliveries to nidaa_app;
grant select on webhook_endpoints to nidaa_worker;
grant select, update, delete on webhook_deliveries to nidaa_worker;
