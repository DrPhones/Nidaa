-- Loyalty (module F): a stamp card per customer per establishment, without
-- any phone number or email. The customer keeps the card's unguessable link;
-- the cashier finds it by its short code to give the reward.

create table loyalty_programs (
  establishment_id  uuid primary key references establishments (id) on delete cascade,
  stamps_required   smallint not null check (stamps_required between 2 and 30),
  reward            text not null check (length(btrim(reward)) between 1 and 100),
  active            boolean not null default true,
  updated_at        timestamptz not null default now()
);

create table loyalty_cards (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete cascade,
  -- The customer's link; never shown to staff.
  token             text not null unique check (token ~ '^[A-Za-z0-9_-]{22}$'),
  -- What the customer shows the cashier (no 0/O/1/I to avoid misreading).
  code              text not null check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  created_at        timestamptz not null default now(),
  unique (establishment_id, code),
  unique (establishment_id, id)
);

-- A ticket linked to a card. It counts as a stamp only once the ticket is
-- handed over (a cancelled or test ticket never counts). One stamp per order:
-- ticket_id is unique.
create table loyalty_stamps (
  establishment_id  uuid not null,
  card_id           uuid not null,
  ticket_id         uuid not null unique,
  created_at        timestamptz not null default now(),
  foreign key (establishment_id, card_id) references loyalty_cards (establishment_id, id) on delete cascade,
  foreign key (establishment_id, ticket_id) references tickets (establishment_id, id) on delete cascade
);
create index loyalty_stamps_card on loyalty_stamps (card_id);

create table loyalty_redemptions (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null,
  card_id           uuid not null,
  stamps_used       smallint not null check (stamps_used > 0),
  reward            text not null,
  redeemed_by       uuid references app_users (id) on delete set null,
  created_at        timestamptz not null default now(),
  foreign key (establishment_id, card_id) references loyalty_cards (establishment_id, id) on delete cascade
);
create index loyalty_redemptions_card on loyalty_redemptions (card_id);
create index loyalty_redemptions_establishment on loyalty_redemptions (establishment_id, created_at desc);

alter table loyalty_programs enable row level security;
alter table loyalty_programs force row level security;
create policy tenant_isolation on loyalty_programs
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table loyalty_cards enable row level security;
alter table loyalty_cards force row level security;
create policy tenant_isolation on loyalty_cards
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table loyalty_stamps enable row level security;
alter table loyalty_stamps force row level security;
create policy tenant_isolation on loyalty_stamps
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table loyalty_redemptions enable row level security;
alter table loyalty_redemptions force row level security;
create policy tenant_isolation on loyalty_redemptions
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

grant select, insert, update on loyalty_programs to nidaa_app;
grant select, insert, delete on loyalty_cards, loyalty_stamps to nidaa_app;
grant select, insert on loyalty_redemptions to nidaa_app;
