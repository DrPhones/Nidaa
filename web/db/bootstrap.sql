-- Run once per PostgreSQL cluster, as an administrator, before the first migration:
--
--   psql "$ADMIN_DATABASE_URL" \
--     -v owner_password="..." -v app_password="..." -v worker_password="..." -f db/bootstrap.sql
--
-- nidaa_owner owns the database and runs migrations (MIGRATION_DATABASE_URL).
-- nidaa_app is the role the web app connects as (DATABASE_URL): it owns nothing,
-- cannot bypass row level security, and only gets the grants the migrations give it.
-- nidaa_worker is the background worker's role (WORKER_DATABASE_URL), limited by
-- its own policies to jobs, ticket status and push subscriptions.
-- Neither role is a superuser. Passwords come from psql variables, never from this file.

select format(
  'create role nidaa_owner login password %L nosuperuser nobypassrls nocreaterole',
  :'owner_password')
where not exists (select from pg_roles where rolname = 'nidaa_owner')
\gexec

select format(
  'create role nidaa_app login password %L nosuperuser nobypassrls nocreatedb nocreaterole noinherit',
  :'app_password')
where not exists (select from pg_roles where rolname = 'nidaa_app')
\gexec

select format(
  'create role nidaa_worker login password %L nosuperuser nobypassrls nocreatedb nocreaterole noinherit',
  :'worker_password')
where not exists (select from pg_roles where rolname = 'nidaa_worker')
\gexec

select 'create database nidaa owner nidaa_owner'
where not exists (select from pg_database where datname = 'nidaa')
\gexec

-- Keep the role passwords equal to the configured ones on every run, so
-- rotating a password is: change it in the environment, run this again.
select format('alter role nidaa_owner password %L', :'owner_password')
\gexec
select format('alter role nidaa_app password %L', :'app_password')
\gexec
select format('alter role nidaa_worker password %L', :'worker_password')
\gexec

-- Time limits on the roles themselves, so they hold whatever the client sends:
-- through Hyperdrive (Cloudflare) connection options do not reach PostgreSQL.
alter role nidaa_app set statement_timeout = '10s';
alter role nidaa_app set idle_in_transaction_session_timeout = '15s';
alter role nidaa_worker set statement_timeout = '10s';
alter role nidaa_worker set idle_in_transaction_session_timeout = '15s';
