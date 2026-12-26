-- A menu that builds itself: dish photos on items, a tagline under the shop's
-- name, and menu imports from a link as well as from photos.

-- The line under the shop's name on its customer pages (a slogan), optional.
alter table establishments
  add column tagline text check (tagline is null or length(btrim(tagline)) between 1 and 120);

-- One small photo per menu item. Kept apart from menu_items so the bytes are
-- never read by accident; the browser shrinks the photo before upload. Raster
-- images only (PNG, JPEG, WebP): no SVG, which can carry scripts.
create table menu_item_photos (
  item_id           uuid primary key,
  establishment_id  uuid not null references establishments (id) on delete restrict,
  media_type        text not null check (media_type in ('image/png', 'image/jpeg', 'image/webp')),
  data              bytea not null check (octet_length(data) between 1 and 150000),
  updated_at        timestamptz not null default now(),
  -- An item's photo goes with the item, and can never point at another shop's item.
  foreign key (establishment_id, item_id) references menu_items (establishment_id, id) on delete cascade
);
create index menu_item_photos_establishment_idx on menu_item_photos (establishment_id);

alter table menu_item_photos enable row level security;
alter table menu_item_photos force row level security;
create policy tenant_isolation on menu_item_photos
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());
-- The public menu shows photos of PUBLISHED items of the establishment in the slug only.
create policy public_menu on menu_item_photos
  for select
  using (
    exists (
      select 1 from menu_items i
      where i.id = menu_item_photos.item_id
        and i.status = 'published'
        and i.establishment_id in (select id from establishments where slug = app_public_slug())
    )
  );

grant select, insert, update, delete on menu_item_photos to nidaa_app;

-- Where an import came from. For a link only the host is kept, for troubleshooting.
alter table menu_imports
  add column source text not null default 'images' check (source in ('images', 'url')),
  add column source_host text check (source_host is null or length(source_host) <= 253),
  add column photos_attached integer check (photos_attached is null or photos_attached >= 0);
