import { randomBytes } from "node:crypto";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { migrate } from "../server/db/migrate";

declare module "vitest" {
  export interface ProvidedContext {
    ownerDatabaseUrl: string;
    appDatabaseUrl: string;
    workerDatabaseUrl: string;
  }
}

// Creates a throwaway database owned by a non-superuser owner role, migrates it
// as that owner, and hands the tests one URL per role. Tests use their own login
// roles (nidaa_test_owner, and nidaa_test_app which inherits nidaa_app's grants)
// so a test run never touches the passwords of the real nidaa_owner/nidaa_app.
// Passwords are random per run and never written to disk.
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const adminUrl = process.env.TEST_ADMIN_DATABASE_URL;
  if (!adminUrl) {
    throw new Error("TEST_ADMIN_DATABASE_URL is not set: integration tests need a PostgreSQL admin connection");
  }

  // Runs side by side (`vitest run --shard=1/3` and so on) each need their own
  // login roles: a run sets new passwords on its roles when it starts.
  const suffix = process.env.TEST_ROLE_SUFFIX ?? "";
  if (!/^[a-z0-9_]{0,10}$/.test(suffix)) throw new Error("TEST_ROLE_SUFFIX: up to 10 lowercase letters, digits or _");
  const [ownerRole, appRole, workerRole] = ["owner", "app", "worker"].map((role) => `nidaa_test_${role}${suffix}`);
  const ownerPassword = randomBytes(24).toString("hex");
  const appPassword = randomBytes(24).toString("hex");
  const databaseName = `nidaa_test_${process.pid}_${Date.now()}`;

  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  for (const base of ["nidaa_app", "nidaa_worker"]) {
    const { rowCount } = await admin.query("select 1 from pg_roles where rolname = $1", [base]);
    if (rowCount === 0) await admin.query(`create role ${base} nologin nosuperuser nobypassrls`);
  }
  const workerPassword = randomBytes(24).toString("hex");
  await ensureRole(admin, workerRole, workerPassword, "nosuperuser nobypassrls nocreatedb nocreaterole inherit");
  await admin.query(`grant nidaa_worker to ${workerRole}`);
  await ensureRole(admin, ownerRole, ownerPassword, "nosuperuser nobypassrls nocreaterole");
  await ensureRole(admin, appRole, appPassword, "nosuperuser nobypassrls nocreatedb nocreaterole inherit");
  await admin.query(`grant nidaa_app to ${appRole}`);
  await admin.query(`create database ${databaseName} owner ${ownerRole}`);

  const ownerDatabaseUrl = withCredentials(adminUrl, ownerRole, ownerPassword, databaseName);
  const appDatabaseUrl = withCredentials(adminUrl, appRole, appPassword, databaseName);
  const workerDatabaseUrl = withCredentials(adminUrl, workerRole, workerPassword, databaseName);

  const owner = new Client({ connectionString: ownerDatabaseUrl });
  await owner.connect();
  try {
    await migrate(owner);
  } finally {
    await owner.end();
  }

  project.provide("ownerDatabaseUrl", ownerDatabaseUrl);
  project.provide("appDatabaseUrl", appDatabaseUrl);
  project.provide("workerDatabaseUrl", workerDatabaseUrl);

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
