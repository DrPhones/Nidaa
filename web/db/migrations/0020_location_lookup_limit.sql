-- 0020_location_lookup_limit: a daily cap on "read the address from the link"
-- per establishment. Each lookup contacts Google Maps and OpenStreetMap from
-- this site's address; without a cap one account could get the site refused by
-- them for every shop. A counter and its day, updated in one statement.
alter table establishments
  add column location_lookups_day date,
  add column location_lookups     integer not null default 0 check (location_lookups >= 0);

-- nidaa_app already updates establishments within row level security; table grants cover the new columns.
