-- 0005_tickets: order tickets (the "call the customer" pager), push
-- subscriptions, display screens, POS API keys and a jobs queue.

create type ticket_status as enum ('waiting', 'ready', 'seen', 'handed_over', 'cancelled');

create table tickets (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  branch_id         uuid not null,
  business_date     date not null,
  number            text not null check (number ~ '^[A-Za-z0-9-]{1,10}$'),
  customer_name     text check (customer_name is null or length(customer_name) <= 60),
  note              text check (note is null or length(note) <= 200),
  external_ref      text check (external_ref is null or length(external_ref) <= 100),
  -- Unguessable id for the customer's page; the ticket id is never shown.
  public_token      text not null unique check (public_token ~ '^[A-Za-z0-9_-]{22}$'),
  status            ticket_status not null default 'waiting',
  created_via       text not null check (created_via in ('dashboard', 'api', 'screen')),
  created_at        timestamptz not null default now(),
  ready_at          timestamptz,
  seen_at           timestamptz,
  handed_over_at    timestamptz,
  cancelled_at      timestamptz,
  pii_cleared_at    timestamptz,
  foreign key (establishment_id, branch_id) references branches (establishment_id, id),
  unique (establishment_id, id)
);
-- One live ticket per number, per branch, per business day.
create unique index tickets_number_per_day
  on tickets (branch_id, business_date, number)
  where status <> 'cancelled';
create index tickets_branch_day_idx on tickets (establishment_id, branch_id, business_date, status);
create index tickets_pii_idx on tickets (created_at) where pii_cleared_at is null;

-- Forward-only state machine, enforced in the database so no code path can
-- move a ticket backwards (e.g. from handed over back to waiting).
create function tickets_check_transition() returns trigger
  language plpgsql
  as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if not (
    (old.status = 'waiting' and new.status in ('ready', 'cancelled')) or
    (old.status = 'ready'   and new.status in ('seen', 'handed_over', 'cancelled')) or
    (old.status = 'seen'    and new.status in ('handed_over', 'cancelled'))
  ) then
    raise exception 'invalid ticket transition % -> %', old.status, new.status
      using errcode = '23514';
  end if;
  return new;
end $$;

create trigger tickets_transition
  before update of status on tickets
  for each row execute function tickets_check_transition();

-- Web Push subscriptions belong to one ticket and die with it.
create table push_subscriptions (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null,
  ticket_id         uuid not null,
  endpoint          text not null check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh            text not null check (length(p256dh) <= 200),
  auth              text not null check (length(auth) <= 100),
  created_at        timestamptz not null default now(),
  foreign key (establishment_id, ticket_id) references tickets (establishment_id, id) on delete cascade,
  unique (ticket_id, endpoint)
);

-- Display screens (kitchen, waiting area). The link holds a random token; only
-- its hash is stored, and a screen can be revoked.
create table screens (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null,
  branch_id         uuid not null,
  kind              text not null check (kind in ('kitchen', 'waiting')),
  name              text not null check (length(btrim(name)) between 1 and 60),
  token_hash        bytea not null unique check (octet_length(token_hash) = 32),
  created_at        timestamptz not null default now(),
  revoked_at        timestamptz,
  foreign key (establishment_id, branch_id) references branches (establishment_id, id)
);

-- POS / integration API keys. Only a hash is stored; the prefix helps the
-- owner recognise a key. A key may be limited to one branch.
create table api_keys (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  branch_id         uuid,
  name              text not null check (length(btrim(name)) between 1 and 60),
  prefix            text not null check (prefix ~ '^nd_(live|test)_[A-Za-z0-9]{6}$'),
  key_hash          bytea not null unique check (octet_length(key_hash) = 32),
  is_test           boolean not null default false,
  created_at        timestamptz not null default now(),
  last_used_at      timestamptz,
  revoked_at        timestamptz,
  foreign key (establishment_id, branch_id) references branches (establishment_id, id)
);

-- API idempotency: the same key + Idempotency-Key returns the first result.
create table api_idempotency (
  api_key_id        uuid not null references api_keys (id) on delete cascade,
  idempotency_key   text not null check (length(idempotency_key) between 1 and 200),
  request_hash      bytea not null,
  status_code       smallint not null,
  response          jsonb not null,
  created_at        timestamptz not null default now(),
  primary key (api_key_id, idempotency_key)
);

-- Per-key request counter for rate limiting (fixed one-minute windows).
create table api_rate (
  api_key_id        uuid not null references api_keys (id) on delete cascade,
  window_start      timestamptz not null,
  requests          integer not null default 0,
  primary key (api_key_id, window_start)
);

-- Background jobs (push notifications, re-rings). Written in the same
-- transaction as the state change that causes them; run at least once, so
-- every job checks the current state before acting.
create table jobs (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete cascade,
  kind              text not null check (kind in ('ticket_ready_push')),
  ticket_id         uuid,
  run_at            timestamptz not null default now(),
  attempts          smallint not null default 0,
  locked_until      timestamptz,
  done_at           timestamptz,
  last_error        text check (last_error is null or length(last_error) <= 500),
  created_at        timestamptz not null default now()
);
create index jobs_due_idx on jobs (run_at) where done_at is null;

-- Tenant isolation on everything above.
alter table tickets enable row level security;
alter table tickets force row level security;
create policy tenant_isolation on tickets
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table push_subscriptions enable row level security;
alter table push_subscriptions force row level security;
create policy tenant_isolation on push_subscriptions
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table screens enable row level security;
alter table screens force row level security;
create policy tenant_isolation on screens
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table api_keys enable row level security;
alter table api_keys force row level security;
create policy tenant_isolation on api_keys
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table jobs enable row level security;
alter table jobs force row level security;
create policy tenant_isolation on jobs
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

-- Lookups that happen before the establishment is known: a customer opening
-- their ticket link, a display screen, a POS API call. The server sets the
-- unguessable token (or its hash) transaction-locally; these SELECT-only
-- policies then expose that one row, from which the server takes the
-- establishment id and switches to the normal tenant context.
create function app_lookup(p_name text) returns text
  language sql stable
  as $$ select nullif(current_setting('app.lookup_' || p_name, true), '') $$;

create policy by_public_token on tickets
  for select
  using (public_token = app_lookup('ticket_token'));

create policy by_token_hash on screens
  for select
  using (revoked_at is null and token_hash = decode(app_lookup('screen_token_hash'), 'hex'));

create policy by_key_hash on api_keys
  for select
  using (revoked_at is null and key_hash = decode(app_lookup('api_key_hash'), 'hex'));

-- The background worker connects as its own role (created by db/bootstrap.sql)
-- and works across establishments, but only on what it needs: due jobs,
-- ticket status, push subscriptions, and clearing old customer names.
create policy worker_all on jobs to nidaa_worker using (true) with check (true);
create policy worker_all on tickets to nidaa_worker using (true) with check (true);
create policy worker_all on push_subscriptions to nidaa_worker using (true);
create policy worker_read on establishments for select to nidaa_worker using (true);

grant execute on function app_lookup(text) to nidaa_app, nidaa_worker;
grant execute on function app_current_establishment() to nidaa_worker;
grant usage on schema public to nidaa_worker;
grant select on establishments to nidaa_worker;
grant select, update on jobs, tickets to nidaa_worker;
grant select, delete on push_subscriptions to nidaa_worker;

grant select, insert, update on tickets, screens, api_keys, jobs to nidaa_app;
grant select, insert, delete on push_subscriptions to nidaa_app;
grant select, insert, update, delete on api_idempotency, api_rate to nidaa_app;
