-- 0018_branch_location: where a branch is, so customers can find it.

-- The owner pastes the branch's Google Maps link. The server reads the
-- coordinates from it and suggests the address; the owner can correct the text.
alter table branches
  -- Only https links are stored; the server also checks the host is Google Maps.
  add column maps_url   text check (maps_url is null or (maps_url like 'https://%' and length(maps_url) between 12 and 2048)),
  add column latitude   numeric(9, 6) check (latitude is null or latitude between -90 and 90),
  add column longitude  numeric(9, 6) check (longitude is null or longitude between -180 and 180),
  add column street     text check (street is null or length(btrim(street)) between 1 and 120),
  add column district   text check (district is null or length(btrim(district)) between 1 and 120),
  add column city       text check (city is null or length(btrim(city)) between 1 and 120),
  add constraint branches_coordinates_together check ((latitude is null) = (longitude is null));

-- Public pages (the menu) list the branches of the establishment in the slug:
-- SELECT only, and only that one establishment's branches. Until now public
-- pages could not read branches at all (see 0003_menu).
create policy public_by_slug on branches
  for select
  using (establishment_id in (select id from establishments where slug = app_public_slug()));

-- nidaa_app already holds select, insert, update and delete on branches (0001_init);
-- table grants cover the new columns.
