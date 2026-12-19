import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { migrate, MIGRATIONS_DIR } from "./migrate";

let owner: Client;
let scratch: string;

beforeAll(async () => {
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
  scratch = await mkdtemp(path.join(tmpdir(), "nidaa-migrations-"));
});

afterAll(async () => {
  await owner.end();
  await rm(scratch, { recursive: true, force: true });
});

describe("migrate", () => {
  it("does nothing when every migration is already applied", async () => {
    expect(await migrate(owner)).toEqual([]);
  });

  it("refuses to run when an applied migration was edited", async () => {
    const dir = path.join(scratch, "edited");
    await cp(MIGRATIONS_DIR, dir, { recursive: true });
    await writeFile(path.join(dir, "0001_init.sql"), "-- edited\n", { flag: "a" });
    await expect(migrate(owner, dir)).rejects.toThrow("was edited after it was applied");
  });

  it("refuses to run when an applied migration is missing", async () => {
    const dir = path.join(scratch, "empty");
    await cp(MIGRATIONS_DIR, dir, { recursive: true, filter: (src) => !src.endsWith(".sql") });
    await expect(migrate(owner, dir)).rejects.toThrow("missing from disk");
  });

  it("rejects a badly named migration file", async () => {
    const dir = path.join(scratch, "bad-name");
    await cp(MIGRATIONS_DIR, dir, { recursive: true });
    await writeFile(path.join(dir, "add stuff.sql"), "select 1;\n");
    await expect(migrate(owner, dir)).rejects.toThrow("must look like");
  });

  it("applies nothing when one pending migration fails", async () => {
    const dir = path.join(scratch, "failing");
    await cp(MIGRATIONS_DIR, dir, { recursive: true });
    await writeFile(path.join(dir, "9998_ok.sql"), "create table should_not_exist (id int);\n");
    await writeFile(path.join(dir, "9999_broken.sql"), "this is not sql;\n");
    await expect(migrate(owner, dir)).rejects.toThrow();
    const { rows } = await owner.query("select to_regclass('should_not_exist') as t");
    expect(rows[0].t).toBeNull();
  });
});
