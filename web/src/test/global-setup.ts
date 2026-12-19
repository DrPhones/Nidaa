import { randomBytes } from "node:crypto";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { migrate } from "../server/db/migrate";

declare module "vitest" {
  export interface ProvidedContext {
    ownerDatabaseUrl: string;
    appDatabaseUrl: string;
  }
}

// Creates a throwaway database owned by a non-superuser owner role, migrates it
// as that owner, and hands the tests one URL per role. Passwords are random per
// run and never written to disk.
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const adminUrl = process.env.TEST_ADMIN_DATABASE_URL;
  if (!adminUrl) {
    throw new Error("TEST_ADMIN_DATABASE_URL is not set: integration tests need a PostgreSQL admin connection");
  }

  const ownerPassword = randomBytes(24).toString("hex");
  const appPassword = randomBytes(24).toString("hex");
  const databaseName = `nidaa_test_${process.pid}_${Date.now()}`;

  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await ensureRole(admin, "nidaa_owner", ownerPassword, "nosuperuser nobypassrls nocreaterole");
  await ensureRole(admin, "nidaa_app", appPassword, "nosuperuser nobypassrls nocreatedb nocreaterole noinherit");
  await admin.query(`create database ${databaseName} owner nidaa_owner`);

  const ownerDatabaseUrl = withCredentials(adminUrl, "nidaa_owner", ownerPassword, databaseName);
  const appDatabaseUrl = withCredentials(adminUrl, "nidaa_app", appPassword, databaseName);

  const owner = new Client({ connectionString: ownerDatabaseUrl });
  await owner.connect();
  try {
    await migrate(owner);
  } finally {
    await owner.end();
  }

  project.provide("ownerDatabaseUrl", ownerDatabaseUrl);
  project.provide("appDatabaseUrl", appDatabaseUrl);

  return async () => {
    await admin.query(`drop database if exists ${databaseName} with (force)`);
    await admin.end();
  };
}

async function ensureRole(admin: Client, name: string, password: string, attributes: string): Promise<void> {
  const { rowCount } = await admin.query("select 1 from pg_roles where rolname = $1", [name]);
  const verb = rowCount === 0 ? "create" : "alter";
  const { rows } = await admin.query<{ sql: string }>("select format('%s role %I login password %L ', $1::text, $2::text, $3::text) as sql", [
    verb,
    name,
    password,
  ]);
  await admin.query(rows[0].sql + attributes);
}

function withCredentials(baseUrl: string, user: string, password: string, database: string): string {
  const url = new URL(baseUrl);
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}
