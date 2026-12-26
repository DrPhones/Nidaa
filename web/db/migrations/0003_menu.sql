-- 0003_menu: publishing rules and the public (anonymous) menu view.

-- An AI-imported price must be confirmed by the owner before the item can be
-- shown to customers.
alter table menu_items
  add constraint menu_items_published_price_reviewed
  check (not (status = 'published' and price_needs_review));

-- Public menu pages are read without a session. The server sets the slug the
-- visitor asked for, transaction-locally; these SELECT-only policies then expose
-- that one establishment's name, its sections and its PUBLISHED items, and
-- nothing else (no drafts, no branches, no staff, no other establishment).
create function app_public_slug() returns text
  language sql stable
  as $$ select nullif(current_setting('app.public_slug', true), '') $$;

create policy public_by_slug on establishments
  for select
  using (slug = app_public_slug());

create policy public_menu on menu_sections
  for select
  using (establishment_id in (select id from establishments where slug = app_public_slug()));

create policy public_menu on menu_items
  for select
  using (
    status = 'published'
    and establishment_id in (select id from establishments where slug = app_public_slug())
  );

grant execute on function app_public_slug() to nidaa_app;
