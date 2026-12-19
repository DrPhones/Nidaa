import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { ClientBase } from "pg";

const MIGRATION_FILE = /^\d{4}_[a-z0-9_]+\.sql$/;
// Arbitrary fixed key: two deploys migrating at once wait for each other.
const ADVISORY_LOCK_KEY = 7_263_140_001;

export const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

/**
 * Applies every pending migration in `dir`, in file-name order, inside ONE
 * transaction: either all of them land or none do. Refuses to run when an
 * applied migration was edited or deleted, because the database would no
 * longer match the files.
 *
 * Must run as the owner role (MIGRATION_DATABASE_URL), never as the app role.
 * Statements that cannot run in a transaction (CREATE INDEX CONCURRENTLY) are
 * not supported here and need their own procedure.
 */
export async function migrate(client: ClientBase, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  const badName = files.find((name) => !MIGRATION_FILE.test(name));
  if (badName) {
    throw new Error(`Migration file name must look like 0001_description.sql: ${badName}`);
  }

  await client.query("begin");
  try {
    await client.query("select pg_advisory_xact_lock($1)", [ADVISORY_LOCK_KEY]);
    await client.query(`
      create table if not exists schema_migrations (
        name       text primary key,
        checksum   text not null,
        applied_at timestamptz not null default now()
      )`);

    const { rows } = await client.query<{ name: string; checksum: string }>(
      "select name, checksum from schema_migrations",
    );
    const applied = new Map(rows.map((row) => [row.name, row.checksum]));

    const missing = [...applied.keys()].filter((name) => !files.includes(name));
    if (missing.length > 0) {
      throw new Error(`Applied migrations are missing from disk: ${missing.join(", ")}`);
    }

    const newlyApplied: string[] = [];
    for (const name of files) {
      const sql = await readFile(path.join(dir, name), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const appliedChecksum = applied.get(name);
      if (appliedChecksum !== undefined) {
        if (appliedChecksum !== checksum) {
          throw new Error(`Migration ${name} was edited after it was applied; add a new migration instead`);
        }
        continue;
      }
      await client.query(sql);
      await client.query("insert into schema_migrations (name, checksum) values ($1, $2)", [name, checksum]);
      newlyApplied.push(name);
    }

    await client.query("commit");
    return newlyApplied;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "Migration failed and the rollback also failed");
    }
    throw error;
  }
}
