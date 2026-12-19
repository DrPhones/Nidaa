-- A: the establishment's brand colour and logo, shown on its customer pages.

-- Lowercase #rrggbb only, so it can be placed in a style attribute safely.
alter table establishments
  add column brand_color text check (brand_color is null or brand_color ~ '^#[0-9a-f]{6}$');

-- Kept apart from establishments so the image bytes are never read by accident.
-- Raster images only (PNG, JPEG, WebP): no SVG, which can carry scripts.
create table establishment_logos (
  establishment_id  uuid primary key references establishments (id) on delete cascade,
  media_type        text not null check (media_type in ('image/png', 'image/jpeg', 'image/webp')),
  data              bytea not null check (octet_length(data) between 1 and 300000),
  updated_at        timestamptz not null default now()
);

alter table establishment_logos enable row level security;
alter table establishment_logos force row level security;
create policy tenant_isolation on establishment_logos
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());
-- Public pages read the logo of the establishment in the slug only.
create policy public_by_slug on establishment_logos
  for select
  using (establishment_id in (select id from establishments where slug = app_public_slug()));

grant select, insert, update, delete on establishment_logos to nidaa_app;
