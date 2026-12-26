-- 0004_menu_imports: one row per AI menu import, for the daily limit, cost
-- tracking and troubleshooting. The photo itself is never stored.

create table menu_imports (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references establishments (id) on delete restrict,
  requested_by      uuid not null references app_users (id) on delete restrict,
  status            text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  model             text not null,
  error_code        text check (error_code is null or length(error_code) <= 40),
  input_tokens      integer check (input_tokens is null or input_tokens >= 0),
  output_tokens     integer check (output_tokens is null or output_tokens >= 0),
  items_created     integer check (items_created is null or items_created >= 0),
  created_at        timestamptz not null default now(),
  finished_at       timestamptz
);
create index menu_imports_establishment_idx on menu_imports (establishment_id, created_at desc);

alter table menu_imports enable row level security;
alter table menu_imports force row level security;
create policy tenant_isolation on menu_imports
  using (establishment_id = app_current_establishment())
  with check (establishment_id = app_current_establishment());

grant select, insert, update on menu_imports to nidaa_app;
