-- 0021_ordering: customers order from the menu page (pickup, at a table, from
-- the car), and shops of any kind that prepare orders, not only restaurants.

-- ---- The shop ----

-- What the shop makes. It only changes words, starting settings and the order of
-- things on screen; every feature works for every kind.
alter table establishments
  add column business_kind text not null default 'restaurant'
    check (business_kind in ('restaurant', 'cafe', 'bakery', 'juice', 'sweets', 'other'));

alter table branches
  -- Online ordering is off until the owner turns it on for the branch.
  add column orders_enabled      boolean not null default false,
  add column order_types         text[] not null default '{pickup}'
    check (cardinality(order_types) between 1 and 3 and order_types <@ array['pickup', 'table', 'car']),
  -- false: an online order waits for a cashier to accept it.
  add column auto_accept         boolean not null default false,
  add column orders_paused_until timestamptz,
  add column prep_minutes        smallint check (prep_minutes is null or prep_minutes between 1 and 240),
  -- Seven entries, Sunday first: {"open":"08:00","close":"02:00"} or null (closed that day).
  -- null for the whole column: hours not set, always open.
  add column hours               jsonb check (hours is null or (jsonb_array_length(hours) = 7 and octet_length(hours::text) <= 1000)),
  -- A closed branch keeps its orders and reports but is offered nowhere.
  add column closed_at           timestamptz;

-- ---- Tables ----

create table dining_tables (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  branch_id         uuid not null,
  label             text not null check (length(btrim(label)) between 1 and 20),
  -- Printed in the table's QR code. Unguessable, so an order "from table 5" was placed by someone who saw its code.
  code              text not null unique check (code ~ '^[A-Za-z0-9_-]{12}$'),
  created_at        timestamptz not null default now(),
  removed_at        timestamptz,
  foreign key (establishment_id, branch_id) references branches (establishment_id, id),
  unique (establishment_id, id)
);
create unique index dining_tables_label on dining_tables (branch_id, label) where removed_at is null;

-- A customer at a table asks for a waiter or the bill.
create table service_calls (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null,
  branch_id         uuid not null,
  table_id          uuid not null,
  kind              text not null check (kind in ('waiter', 'bill')),
  created_at        timestamptz not null default now(),
  done_at           timestamptz,
  foreign key (establishment_id, branch_id) references branches (establishment_id, id),
  foreign key (establishment_id, table_id) references dining_tables (establishment_id, id) on delete cascade
);
-- Pressing again while the first call is open changes nothing.
create unique index service_calls_open on service_calls (table_id, kind) where done_at is null;
create index service_calls_branch on service_calls (branch_id, created_at) where done_at is null;

-- ---- Menu ----

-- Choices of an item beyond size and paid add-ons: kind of milk, sugar level,
-- how the meat is cooked, which drink comes with the meal.
create table menu_item_groups (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  item_id           uuid not null,
  name_ar           text not null check (length(btrim(name_ar)) between 1 and 60),
  name_en           text check (name_en is null or length(btrim(name_en)) between 1 and 60),
  -- The customer must pick at least one.
  required          boolean not null default false,
  max_choices       smallint not null default 1 check (max_choices between 1 and 10),
  position          integer not null default 0 check (position >= 0),
  created_at        timestamptz not null default now(),
  foreign key (establishment_id, item_id) references menu_items (establishment_id, id) on delete cascade,
  unique (establishment_id, id),
  unique (item_id, name_ar)
);

-- A choice belongs to a group; its price is an extra on top, usually zero.
alter table menu_item_options drop constraint menu_item_options_kind_check;
alter table menu_item_options drop constraint menu_item_options_item_id_kind_name_ar_key;
alter table menu_item_options
  add column group_id uuid,
  add constraint menu_item_options_kind_check check (kind in ('size', 'addon', 'choice') and (kind = 'choice') = (group_id is not null)),
  add constraint menu_item_options_group_fkey foreign key (establishment_id, group_id)
    references menu_item_groups (establishment_id, id) on delete cascade;
create unique index menu_item_options_name on menu_item_options (item_id, kind, group_id, name_ar) nulls not distinct;

alter table menu_items
  add column badges text[] not null default '{}'
    check (badges <@ array['new', 'popular', 'signature', 'spicy', 'vegetarian', 'seasonal']);

-- Sold out in one branch. menu_items.sold_out_until stays the whole shop's.
create table item_sold_out (
  establishment_id  uuid not null,
  item_id           uuid not null,
  branch_id         uuid not null,
  until             timestamptz not null,
  primary key (item_id, branch_id),
  foreign key (establishment_id, item_id) references menu_items (establishment_id, id) on delete cascade,
  foreign key (establishment_id, branch_id) references branches (establishment_id, id) on delete cascade
);

-- ---- Orders ----

-- An online order the shop has not accepted yet. Compared only inside plpgsql
-- below: a new enum value cannot be used in the transaction that adds it.
alter type ticket_status add value if not exists 'placed' before 'waiting';

alter table tickets drop constraint tickets_created_via_check;
alter table tickets
  add constraint tickets_created_via_check check (created_via in ('dashboard', 'api', 'screen', 'online')),
  add column order_type     text not null default 'pickup' check (order_type in ('pickup', 'table', 'car')),
  add column table_id       uuid,
  -- As it was when ordered: a table can be renamed or removed later.
  add column table_label    text check (table_label is null or length(table_label) <= 20),
  add column car_details    text check (car_details is null or length(car_details) <= 80),
  -- Money of the order, null for a ticket that is only a number. SAR, never a float.
  add column subtotal       numeric(10, 2) check (subtotal is null or subtotal >= 0),
  add column discount       numeric(10, 2) not null default 0 check (discount >= 0),
  add column total          numeric(10, 2) check (total is null or total >= 0),
  add column promo_code     text check (promo_code is null or length(promo_code) <= 20),
  add column accepted_at    timestamptz,
  add column wanted_at      timestamptz,
  add column arrived_at     timestamptz,
  add column paid_at        timestamptz,
  add column paid_method    text check (paid_method is null or paid_method in ('cash', 'card', 'online')),
  add column cancel_reason  text check (cancel_reason is null or length(cancel_reason) <= 200),
  add column lang           text not null default 'ar' check (lang in ('ar', 'en')),
  -- Made by the customer's page for each order: sending the same order twice creates one.
  add column placed_key     uuid,
  -- The last ring that reached a push service, and the last that reached none.
  add column ring_sent_at   timestamptz,
  add column ring_failed_at timestamptz,
  add constraint tickets_table_fkey foreign key (establishment_id, table_id) references dining_tables (establishment_id, id),
  add constraint tickets_paid_together check ((paid_at is null) = (paid_method is null)),
  add constraint tickets_total_adds_up check (total is null or total = subtotal - discount);
create unique index tickets_placed_key on tickets (establishment_id, placed_key) where placed_key is not null;

-- What was ordered, with the names and prices of that moment.
create table ticket_items (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null,
  ticket_id         uuid not null,
  -- The menu item, for "most ordered" reports. No foreign key: the item may be deleted later.
  item_id           uuid,
  position          smallint not null,
  name_ar           text not null check (length(name_ar) <= 120),
  name_en           text check (name_en is null or length(name_en) <= 120),
  -- [{"ar":"حليب شوفان","en":"Oat milk"}], sizes first.
  options           jsonb not null default '[]'::jsonb check (octet_length(options::text) <= 8000),
  unit_price        numeric(10, 2) not null check (unit_price >= 0),
  quantity          smallint not null check (quantity between 1 and 99),
  foreign key (establishment_id, ticket_id) references tickets (establishment_id, id) on delete cascade,
  unique (ticket_id, position)
);
create index ticket_items_item on ticket_items (establishment_id, item_id);

-- Numbers the shop did not give itself: A1, A2, … per branch and business day.
create table order_counters (
  establishment_id  uuid not null,
  branch_id         uuid not null,
  business_date     date not null,
  last_number       integer not null check (last_number > 0),
  primary key (branch_id, business_date),
  foreign key (establishment_id, branch_id) references branches (establishment_id, id) on delete cascade
);

-- Requests from the public menu per visitor and shop, to stop floods. `visitor`
-- is a keyed hash of the address, never the address; rows live for an hour.
create table public_rate (
  establishment_id  uuid not null references establishments (id) on delete cascade,
  action            text not null check (action in ('order', 'call', 'card', 'promo')),
  visitor           bytea not null check (octet_length(visitor) = 32),
  window_start      timestamptz not null,
  requests          integer not null default 0,
  primary key (establishment_id, action, visitor, window_start)
);
create index public_rate_window on public_rate (window_start);

-- Forward-only, now starting from "placed".
create or replace function tickets_check_transition() returns trigger
  language plpgsql
  as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if not (
    (old.status = 'placed'  and new.status in ('waiting', 'cancelled')) or
    (old.status = 'waiting' and new.status in ('ready', 'handed_over', 'cancelled')) or
    (old.status = 'ready'   and new.status in ('seen', 'handed_over', 'cancelled')) or
    (old.status = 'seen'    and new.status in ('handed_over', 'cancelled'))
  ) then
    raise exception 'invalid ticket transition % -> %', old.status, new.status
      using errcode = '23514';
  end if;
  return new;
end $$;

-- A shop's own system can learn about online orders.
alter table webhook_deliveries drop constraint webhook_deliveries_event_type_check;
alter table webhook_deliveries add constraint webhook_deliveries_event_type_check
  check (event_type in ('ticket.placed', 'ticket.accepted', 'ticket.ready', 'ticket.seen', 'ticket.handed_over', 'ticket.cancelled'));

-- ---- Isolation ----

do $$
declare
  t text;
begin
  foreach t in array array['dining_tables', 'service_calls', 'menu_item_groups', 'item_sold_out', 'ticket_items', 'order_counters', 'public_rate'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (establishment_id = app_current_establishment()) with check (establishment_id = app_current_establishment())', t);
  end loop;
end $$;

-- The public menu also reads the choices of published items and what is sold out where.
create policy public_menu on menu_item_groups
  for select
  using (
    exists (
      select 1 from menu_items i
      where i.id = menu_item_groups.item_id
        and i.status = 'published'
        and i.establishment_id in (select id from establishments where slug = app_public_slug())
    )
  );
create policy public_menu on item_sold_out
  for select
  using (establishment_id in (select id from establishments where slug = app_public_slug()));

grant select, insert, update on dining_tables, service_calls, order_counters, public_rate to nidaa_app;
grant select, insert, update, delete on menu_item_groups, item_sold_out to nidaa_app;
grant update on menu_item_options to nidaa_app;
grant select, insert on ticket_items to nidaa_app;

-- The worker's hourly clean-up. It already updates tickets (customer details after 30 days).
create policy worker_cleanup on public_rate for all to nidaa_worker using (true);
create policy worker_cleanup on item_sold_out for all to nidaa_worker using (true);
grant select, delete on public_rate, item_sold_out to nidaa_worker;
