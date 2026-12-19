-- 0002_auth: email sign-in codes, sessions, and a signed-in user's own view.

create function app_current_user() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

-- A signed-in user may READ their own memberships and the establishments they
-- belong to (to pick one), and their own user row. Writes stay limited to the
-- current establishment by the tenant_isolation policies of 0001. The user id is
-- set transaction-locally by the server from a verified session, like the
-- establishment id.
create policy own_memberships on memberships
  for select
  using (user_id = app_current_user());

create policy member_establishments on establishments
  for select
  using (exists (
    select 1 from memberships m
    where m.establishment_id = establishments.id
      and m.user_id = app_current_user()
  ));

create policy self on app_users
  for select
  using (id = app_current_user());

-- One-time sign-in codes. Only an HMAC of the code is stored. A new request
-- retires the previous codes for the same email.
create table login_codes (
  id           uuid primary key default gen_random_uuid(),
  email        text not null check (email = lower(btrim(email)) and length(email) <= 254),
  code_hash    bytea not null check (octet_length(code_hash) = 32),
  expires_at   timestamptz not null,
  attempts     smallint not null default 0 check (attempts >= 0),
  consumed_at  timestamptz,
  ip           text check (ip is null or length(ip) <= 64),
  created_at   timestamptz not null default now()
);
create index login_codes_email_idx on login_codes (email, created_at desc);
create index login_codes_ip_idx on login_codes (ip, created_at desc) where ip is not null;

-- Server-side sessions. The cookie holds a random token; only its SHA-256 is
-- stored, so a database leak does not hand out live sessions.
create table sessions (
  token_hash               bytea primary key check (octet_length(token_hash) = 32),
  user_id                  uuid not null references app_users (id) on delete cascade,
  active_establishment_id  uuid references establishments (id) on delete set null,
  expires_at               timestamptz not null,
  created_at               timestamptz not null default now()
);
create index sessions_user_idx on sessions (user_id);

-- Creates the user on first successful sign-in, or returns the existing one.
-- Runs as the owner (app_users is not writable by the app role).
create function auth_upsert_user(p_email text) returns uuid
  language plpgsql
  security definer
  set search_path = pg_catalog, public
  as $$
declare
  v_email text := lower(btrim(p_email));
  v_id uuid;
begin
  insert into app_users (email) values (v_email)
  on conflict (email) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from app_users where email = v_email;
  end if;
  return v_id;
end $$;

revoke execute on function auth_upsert_user(text) from public;
grant execute on function auth_upsert_user(text) to nidaa_app;
grant execute on function app_current_user() to nidaa_app;
grant select, insert, update, delete on login_codes, sessions to nidaa_app;
