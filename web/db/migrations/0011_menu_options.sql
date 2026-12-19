-- B: sizes and add-ons of a menu item. Shown on the menu only: Phase 1 has no
-- ordering, so nothing here is charged.

-- Lets options reference an item together with its establishment, so an option
-- can never point at another establishment's item.
alter table menu_items add constraint menu_items_establishment_item_key unique (establishment_id, id);

create table menu_item_options (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  item_id           uuid not null,
  kind              text not null check (kind in ('size', 'addon')),
  name_ar           text not null check (length(btrim(name_ar)) between 1 and 60),
  name_en           text check (name_en is null or length(btrim(name_en)) between 1 and 60),
  -- size: the item's full price in that size; addon: the extra on top. SAR, never a float.
  price             numeric(10, 2) not null check (price >= 0),
  position          integer not null default 0 check (position >= 0),
  created_at        timestamptz not null default now(),
  foreign key (establishment_id, item_id) references menu_items (establishment_id, id) on delete cascade,
  unique (item_id, kind, name_ar)
);

create index menu_item_options_item_idx on menu_item_options (establishment_id, item_id, kind, position);

alter table menu_item_options enable row level security;
alter table menu_item_options force row level security;
create policy tenant_isolation on menu_item_options
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

-- The public menu shows options of PUBLISHED items of the establishment in the slug only.
create policy public_menu on menu_item_options
  for select
  using (
    exists (
      select 1 from menu_items i
      where i.id = menu_item_options.item_id
        and i.status = 'published'
        and i.establishment_id in (select id from establishments where slug = app_public_slug())
    )
  );

grant select, insert, delete on menu_item_options to nidaa_app;
