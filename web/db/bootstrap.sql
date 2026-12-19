-- Run once per PostgreSQL cluster, as an administrator, before the first migration:
--
--   psql "$ADMIN_DATABASE_URL" \
--     -v owner_password="..." -v app_password="..." -f db/bootstrap.sql
--
-- nidaa_owner owns the database and runs migrations (MIGRATION_DATABASE_URL).
-- nidaa_app is the role the web app connects as (DATABASE_URL): it owns nothing,
-- cannot bypass row level security, and only gets the grants the migrations give it.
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

select 'create database nidaa owner nidaa_owner'
where not exists (select from pg_database where datname = 'nidaa')
\gexec
