-- Ratings (module G): every customer is asked after collecting their order,
-- whatever the stars; the written note reaches the owner only.

-- The establishment's public Google review page, offered to every customer
-- after they rate (never only to high ratings: Google's review policy).
alter table establishments
  add column google_review_url text
  check (google_review_url is null or (google_review_url ~ '^https://' and length(google_review_url) <= 500));

create table ratings (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null,
  ticket_id         uuid not null unique,
  stars             smallint not null check (stars between 1 and 5),
  -- Private feedback for the owner; never shown publicly.
  comment           text check (comment is null or length(comment) between 1 and 1000),
  created_at        timestamptz not null default now(),
  foreign key (establishment_id, ticket_id) references tickets (establishment_id, id) on delete cascade
);
create index ratings_establishment_created on ratings (establishment_id, created_at desc);

alter table ratings enable row level security;
alter table ratings force row level security;
create policy tenant_isolation on ratings
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

grant select, insert on ratings to nidaa_app;

-- The worker clears private notes after 90 days (the reports window).
create policy worker_clear_comment on ratings for all to nidaa_worker using (true) with check (true);
grant select, update (comment) on ratings to nidaa_worker;
