-- 0022_growth: promo codes, a points programme beside stamps, cards taken from
-- the menu page, and messages to card holders who asked for them.

-- ---- Promo codes ----

create table promo_codes (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  code              text not null check (code ~ '^[A-Z0-9]{3,20}$'),
  kind              text not null check (kind in ('percent', 'amount')),
  value             numeric(10, 2) not null check (value > 0 and (kind <> 'percent' or value <= 100)),
  min_total         numeric(10, 2) not null default 0 check (min_total >= 0),
  -- A ceiling for a percentage, optional.
  max_discount      numeric(10, 2) check (max_discount is null or max_discount > 0),
  starts_at         timestamptz,
  ends_at           timestamptz,
  max_uses          integer check (max_uses is null or max_uses > 0),
  uses              integer not null default 0 check (uses >= 0),
  active            boolean not null default true,
  created_at        timestamptz not null default now(),
  -- The last word on the limit: no code path can use a code more often than allowed.
  check (max_uses is null or uses <= max_uses),
  check (starts_at is null or ends_at is null or ends_at > starts_at),
  unique (establishment_id, code)
);

-- ---- Points ----

alter table loyalty_programs drop constraint loyalty_programs_stamps_required_check;
alter table loyalty_programs alter column stamps_required type integer;
alter table loyalty_programs
  add column kind text not null default 'stamps' check (kind in ('stamps', 'points')),
  -- Points per riyal of the order's total (points programme only).
  add column points_per_riyal numeric(6, 2) not null default 1 check (points_per_riyal > 0),
  add constraint loyalty_programs_required_check check (
    (kind = 'stamps' and stamps_required between 2 and 30) or (kind = 'points' and stamps_required between 10 and 100000));

-- What the order earned, fixed when it is linked to the card: changing the
-- programme later never rewrites what customers already have. Stamps and points
-- are counted apart, so switching the programme does not turn 5 stamps into 5 points.
alter table loyalty_stamps
  add column kind  text not null default 'stamps' check (kind in ('stamps', 'points')),
  add column units integer not null default 1 check (units >= 0);
alter table loyalty_redemptions alter column stamps_used type integer;
alter table loyalty_redemptions
  add column kind text not null default 'stamps' check (kind in ('stamps', 'points'));

-- ---- Messages to card holders ----

-- A card holder's browser, registered by the customer on their own card page to
-- receive the shop's messages. Goes with the card; the customer can switch it off.
create table card_subscriptions (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null,
  card_id           uuid not null,
  endpoint          text not null check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh            text not null check (length(p256dh) <= 200),
  auth              text not null check (length(auth) <= 100),
  created_at        timestamptz not null default now(),
  foreign key (establishment_id, card_id) references loyalty_cards (establishment_id, id) on delete cascade,
  unique (card_id, endpoint)
);
create index card_subscriptions_establishment on card_subscriptions (establishment_id);

create table campaigns (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  title             text not null check (length(btrim(title)) between 1 and 60),
  body              text not null check (length(btrim(body)) between 1 and 180),
  created_by        uuid references app_users (id) on delete set null,
  created_at        timestamptz not null default now(),
  recipients        integer not null default 0 check (recipients >= 0),
  sent              integer not null default 0 check (sent >= 0),
  unique (establishment_id, id)
);
create index campaigns_recent on campaigns (establishment_id, created_at desc);

alter table jobs drop constraint jobs_kind_check;
alter table jobs
  add constraint jobs_kind_check check (kind in ('ticket_ready_push', 'campaign_push')),
  add column campaign_id uuid,
  add column card_subscription_ids uuid[],
  add constraint jobs_campaign_fkey foreign key (establishment_id, campaign_id) references campaigns (establishment_id, id) on delete cascade,
  add constraint jobs_campaign_complete check ((kind = 'campaign_push') = (campaign_id is not null and card_subscription_ids is not null));

-- ---- Isolation ----

do $$
declare
  t text;
begin
  foreach t in array array['promo_codes', 'card_subscriptions', 'campaigns'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (establishment_id = app_current_establishment()) with check (establishment_id = app_current_establishment())', t);
  end loop;
end $$;

grant select, insert, update, delete on promo_codes to nidaa_app;
grant select, insert, delete on card_subscriptions to nidaa_app;
grant select, insert, update on campaigns to nidaa_app;

create policy worker_all on card_subscriptions for all to nidaa_worker using (true);
create policy worker_all on campaigns for all to nidaa_worker using (true) with check (true);
grant select, delete on card_subscriptions to nidaa_worker;
grant select, update (sent) on campaigns to nidaa_worker;
-- The message links to the card, so the worker reads the card's link.
create policy worker_read on loyalty_cards for select to nidaa_worker using (true);
grant select on loyalty_cards to nidaa_worker;
