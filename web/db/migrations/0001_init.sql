-- 0001_init: tenancy foundation and menu.
--
-- Tenant = establishment. Every tenant-owned table carries establishment_id and is
-- protected by row level security keyed on the transaction-local setting
-- app.establishment_id, which the server sets from the authenticated session
-- (src/server/db/tenant.ts). RLS is FORCEd so the table owner is subject to it too.
-- Cross-table references use composite (establishment_id, id) foreign keys so a row
-- can never point at another tenant's row, even through a bug that bypasses RLS.

-- gen_random_uuid() is built into PostgreSQL 13+, so no extension is needed.

create function app_current_establishment() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.establishment_id', true), '')::uuid $$;

create table establishments (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 120),
  slug        text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  created_at  timestamptz not null default now()
);

create table branches (
  id                      uuid primary key default gen_random_uuid(),
  establishment_id        uuid not null references establishments (id) on delete restrict,
  name                    text not null check (length(btrim(name)) between 1 and 120),
  timezone                text not null default 'Asia/Riyadh',
  business_day_starts_at  time not null default '04:00',
  created_at              timestamptz not null default now(),
  unique (establishment_id, id)
);

create table app_users (
  id          uuid primary key default gen_random_uuid(),
  email       text not null unique
              check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at  timestamptz not null default now()
);

create type member_role as enum ('owner', 'branch_manager', 'cashier');

create table memberships (
  establishment_id  uuid not null references establishments (id) on delete restrict,
  user_id           uuid not null references app_users (id) on delete restrict,
  role              member_role not null,
  branch_id         uuid,
  created_at        timestamptz not null default now(),
  primary key (establishment_id, user_id),
  foreign key (establishment_id, branch_id) references branches (establishment_id, id),
  -- owners span the whole establishment; managers and cashiers belong to one branch
  check ((role = 'owner') = (branch_id is null))
);

create table menu_sections (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  name_ar           text not null check (length(btrim(name_ar)) between 1 and 80),
  name_en           text check (name_en is null or length(btrim(name_en)) between 1 and 80),
  position          integer not null default 0 check (position >= 0),
  created_at        timestamptz not null default now(),
  unique (establishment_id, id)
);

create type menu_item_status as enum ('draft', 'published');

create table menu_items (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  section_id        uuid not null,
  name_ar           text not null check (length(btrim(name_ar)) between 1 and 120),
  name_en           text check (name_en is null or length(btrim(name_en)) between 1 and 120),
  description_ar    text check (description_ar is null or length(description_ar) <= 500),
  description_en    text check (description_en is null or length(description_en) <= 500),
  -- SAR with two decimals; never a float
  price             numeric(10, 2) not null check (price >= 0),
  calories          integer check (calories is null or calories between 0 and 10000),
  allergens         text[] not null default '{}',
  status            menu_item_status not null default 'draft',
  -- AI-imported prices stay flagged until the owner confirms them (plan C2)
  price_needs_review boolean not null default false,
  sold_out_until    timestamptz,
  position          integer not null default 0 check (position >= 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (establishment_id, section_id) references menu_sections (establishment_id, id)
);

-- Row level security: deny by default, allow only the current establishment.
alter table establishments enable row level security;
alter table establishments force row level security;
create policy tenant_isolation on establishments
  using (id = app_current_establishment())
  with check (id = app_current_establishment());

alter table branches enable row level security;
alter table branches force row level security;
create policy tenant_isolation on branches
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table memberships enable row level security;
alter table memberships force row level security;
create policy tenant_isolation on memberships
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table menu_sections enable row level security;
alter table menu_sections force row level security;
create policy tenant_isolation on menu_sections
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

alter table menu_items enable row level security;
alter table menu_items force row level security;
create policy tenant_isolation on menu_items
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

-- app_users is global (one person can belong to several establishments), so it is
-- not FORCEd like the tenant tables: the owner role manages it. The runtime role
-- may only READ members of the current establishment. Creating users and looking
-- them up by email at sign-in happen in narrow SECURITY DEFINER functions owned by
-- the owner role, added with the auth slice, never by widening this policy.
alter table app_users enable row level security;
create policy members_of_current_establishment on app_users
  for select
  using (exists (
    select 1 from memberships m
    where m.user_id = app_users.id
      and m.establishment_id = app_current_establishment()
  ));

create function set_updated_at() returns trigger
  language plpgsql
  as $$ begin new.updated_at := now(); return new; end $$;

create trigger menu_items_set_updated_at
  before update on menu_items
  for each row execute function set_updated_at();

-- Indexes for the access paths the app uses: everything is read per establishment.
create index branches_establishment_idx on branches (establishment_id);
create index memberships_user_idx on memberships (user_id);
create index menu_sections_establishment_idx on menu_sections (establishment_id, position);
create index menu_items_section_idx on menu_items (establishment_id, section_id, position);

-- Runtime role: created once per cluster by db/bootstrap.sql (non-owner, no BYPASSRLS).
-- It gets data access only; it cannot create, alter or drop anything.
grant usage on schema public to nidaa_app;
grant select, insert, update, delete
  on establishments, branches, memberships, menu_sections, menu_items
  to nidaa_app;
grant select on app_users to nidaa_app;
grant execute on function app_current_establishment() to nidaa_app;
