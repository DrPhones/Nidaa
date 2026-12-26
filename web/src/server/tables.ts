import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { isPgError, withDbContext } from "./db/tenant";
import { TABLE_CODE, withPublicShop } from "./orders";
import { overPublicLimit } from "./public-rate";

/** Tables of a branch, each with its own QR code, and the calls their customers make. */

export const MAX_TABLES = 200;
export type DiningTable = { id: string; label: string; code: string };

const newCode = () => randomBytes(9).toString("base64url"); // 12 characters, 72 bits

export async function listTables(pool: Pool, establishmentId: string, branchId: string): Promise<DiningTable[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<DiningTable>(
      `select id, label, code from dining_tables where branch_id = $1 and removed_at is null
       order by nullif(regexp_replace(label, '\\D', '', 'g'), '')::numeric nulls last, label`,
      [branchId],
    );
    return rows;
  });
}

export type AddTablesResult = { ok: true; added: number; skipped: number } | { ok: false; reason: "branch_not_found" | "too_many" };

/** Adds tables by name; a name the branch already uses is skipped, so adding "1 to 20" twice is harmless. */
export async function addTables(pool: Pool, establishmentId: string, branchId: string, labels: string[]): Promise<AddTablesResult> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client): Promise<AddTablesResult> => {
      await client.query("select pg_advisory_xact_lock(hashtextextended('tables:' || $1, 0))", [branchId]);
      const { rows } = await client.query<{ n: number }>("select count(*)::int as n from dining_tables where branch_id = $1 and removed_at is null", [branchId]);
      if (rows[0].n + labels.length > MAX_TABLES) return { ok: false, reason: "too_many" };
      const { rowCount } = await client.query(
        `insert into dining_tables (establishment_id, branch_id, label, code)
         select $1, $2, l.label, l.code from unnest($3::text[], $4::text[]) as l(label, code)
         on conflict (branch_id, label) where removed_at is null do nothing`,
        [establishmentId, branchId, labels, labels.map(newCode)],
      );
      const added = rowCount ?? 0;
      return { ok: true, added, skipped: labels.length - added };
    });
  } catch (error) {
    if (isPgError(error, "23503")) return { ok: false, reason: "branch_not_found" };
    throw error;
  }
}

/** Removes a table: its printed code stops working at once. Past orders keep its name. */
export async function removeTable(pool: Pool, establishmentId: string, branchId: string, tableId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rowCount } = await client.query("update dining_tables set removed_at = now() where id = $1 and branch_id = $2 and removed_at is null", [tableId, branchId]);
    if (rowCount !== 1) return false;
    await client.query("update service_calls set done_at = now() where table_id = $1 and done_at is null", [tableId]);
    return true;
  });
}

export async function renameTable(
  pool: Pool,
  establishmentId: string,
  branchId: string,
  tableId: string,
  label: string,
): Promise<{ ok: true } | { ok: false; reason: "not_found" | "duplicate" }> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client) => {
      const { rowCount } = await client.query("update dining_tables set label = $3 where id = $1 and branch_id = $2 and removed_at is null", [tableId, branchId, label]);
      return rowCount === 1 ? ({ ok: true } as const) : ({ ok: false, reason: "not_found" } as const);
    });
  } catch (error) {
    if (isPgError(error, "23505")) return { ok: false, reason: "duplicate" };
    throw error;
  }
}

// ---- Calls from a table ----

export type CallKind = "waiter" | "bill";
export type ServiceCall = { id: string; kind: CallKind; table: string; createdAt: Date };

/** The customer asks for a waiter or the bill. Asking again while the first call is open changes nothing. */
export async function callService(
  pool: Pool,
  slug: string,
  code: string,
  kind: CallKind,
  visitor: (establishmentId: string) => Buffer,
): Promise<"ok" | "not_found" | "rate_limited"> {
  if (!TABLE_CODE.test(code)) return "not_found";
  const result = await withPublicShop(pool, slug, async (client, id) => {
    if (await overPublicLimit(client, id, "call", visitor(id))) return "rate_limited" as const;
    const { rows } = await client.query<{ id: string }>(
      `select d.id from dining_tables d join branches b on b.id = d.branch_id
       where d.code = $1 and d.removed_at is null and b.closed_at is null`,
      [code],
    );
    if (!rows[0]) return "not_found" as const;
    await client.query(
      `insert into service_calls (establishment_id, branch_id, table_id, kind) select d.establishment_id, d.branch_id, d.id, $2 from dining_tables d where d.id = $1
       on conflict (table_id, kind) where done_at is null do nothing`,
      [rows[0].id, kind],
    );
    return "ok" as const;
  });
  return result ?? "not_found";
}

/** Open calls of a branch, oldest first. A call nobody closed is dropped after 3 hours. */
export async function listOpenCalls(pool: Pool, establishmentId: string, branchId: string): Promise<ServiceCall[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ id: string; kind: CallKind; label: string; created_at: Date }>(
      `select c.id, c.kind, d.label, c.created_at from service_calls c join dining_tables d on d.id = c.table_id
       where c.branch_id = $1 and c.done_at is null and c.created_at > now() - interval '3 hours' order by c.created_at limit 100`,
      [branchId],
    );
    return rows.map((r) => ({ id: r.id, kind: r.kind, table: r.label, createdAt: r.created_at }));
  });
}

export async function finishCall(pool: Pool, establishmentId: string, branchId: string, callId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rowCount } = await client.query("update service_calls set done_at = now() where id = $1 and branch_id = $2 and done_at is null", [callId, branchId]);
    return rowCount === 1;
  });
}
