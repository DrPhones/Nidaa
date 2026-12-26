import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { isPgError, withDbContext } from "./db/tenant";
import { MAX_GROUPS_PER_ITEM, priceSchema } from "./menu";
import type { MenuTableRow } from "@/lib/menu-table";

/** Editing beyond a single item's form: groups of choices, options, order on the page, sold out per branch, pasted lists. */

const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

export const groupInputSchema = z.object({
  nameAr: z.string().trim().min(1, "اكتب السؤال، مثل: نوع الحليب").max(60),
  nameEn: text(60),
  required: z.boolean(),
  maxChoices: z.coerce.number().int().min(1, "من 1 إلى 10").max(10, "من 1 إلى 10"),
});
export type GroupInput = z.infer<typeof groupInputSchema>;

export type SaveGroupResult = { ok: true; id: string } | { ok: false; reason: "not_found" | "too_many" | "duplicate" };

export async function createGroup(pool: Pool, establishmentId: string, itemId: string, input: GroupInput): Promise<SaveGroupResult> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client): Promise<SaveGroupResult> => {
      // The item row is locked so the limit holds when two groups are added at once.
      const item = await client.query("select 1 from menu_items where id = $1 for update", [itemId]);
      if (item.rowCount !== 1) return { ok: false, reason: "not_found" };
      const { rows } = await client.query<{ n: number; next: number }>(
        "select count(*)::int as n, coalesce(max(position) + 1, 0)::int as next from menu_item_groups where item_id = $1",
        [itemId],
      );
      if (rows[0].n >= MAX_GROUPS_PER_ITEM) return { ok: false, reason: "too_many" };
      const created = await client.query<{ id: string }>(
        `insert into menu_item_groups (establishment_id, item_id, name_ar, name_en, required, max_choices, position)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [establishmentId, itemId, input.nameAr, input.nameEn, input.required, input.maxChoices, rows[0].next],
      );
      return { ok: true, id: created.rows[0].id };
    });
  } catch (error) {
    if (isPgError(error, "23505")) return { ok: false, reason: "duplicate" };
    throw error;
  }
}

export async function updateGroup(pool: Pool, establishmentId: string, groupId: string, input: GroupInput): Promise<SaveGroupResult> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client): Promise<SaveGroupResult> => {
      const { rowCount } = await client.query(
        "update menu_item_groups set name_ar = $2, name_en = $3, required = $4, max_choices = $5 where id = $1",
        [groupId, input.nameAr, input.nameEn, input.required, input.maxChoices],
      );
      return rowCount === 1 ? { ok: true, id: groupId } : { ok: false, reason: "not_found" };
    });
  } catch (error) {
    if (isPgError(error, "23505")) return { ok: false, reason: "duplicate" };
    throw error;
  }
}

export async function deleteGroup(pool: Pool, establishmentId: string, groupId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rowCount } = await client.query("delete from menu_item_groups where id = $1", [groupId]);
    return rowCount === 1;
  });
}

export const optionEditSchema = z.object({ nameAr: z.string().trim().min(1, "اكتب اسم الخيار").max(60), nameEn: text(60), price: priceSchema });
export type OptionEdit = z.infer<typeof optionEditSchema>;

export async function updateOption(
  pool: Pool,
  establishmentId: string,
  optionId: string,
  input: OptionEdit,
): Promise<{ ok: true } | { ok: false; reason: "not_found" | "duplicate" }> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client) => {
      const { rowCount } = await client.query("update menu_item_options set name_ar = $2, name_en = $3, price = $4::numeric where id = $1", [
        optionId,
        input.nameAr,
        input.nameEn,
        input.price,
      ]);
      return rowCount === 1 ? ({ ok: true } as const) : ({ ok: false, reason: "not_found" } as const);
    });
  } catch (error) {
    if (isPgError(error, "23505")) return { ok: false, reason: "duplicate" };
    throw error;
  }
}

// ---- Order on the page ----

export type Movable = "section" | "item" | "option" | "group";

/** Each kind's table and which rows are its neighbours. Fixed text, never from a request. */
const SIBLINGS: Record<Movable, { table: string; where: string }> = {
  section: { table: "menu_sections", where: "true" },
  item: { table: "menu_items", where: "r.section_id = me.section_id" },
  option: { table: "menu_item_options", where: "r.item_id = me.item_id and r.kind = me.kind and r.group_id is not distinct from me.group_id" },
  group: { table: "menu_item_groups", where: "r.item_id = me.item_id" },
};

/**
 * Moves one row a place up or down among its neighbours. All of them are
 * renumbered from the order the page shows, so rows that share a position (old
 * imports) end up apart. The lock keeps two quick presses from mixing.
 */
export async function moveRow(pool: Pool, establishmentId: string, kind: Movable, id: string, direction: "up" | "down"): Promise<boolean> {
  const { table, where } = SIBLINGS[kind];
  return withDbContext(pool, { establishmentId }, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended('menu-order:' || $1, 0))", [establishmentId]);
    const { rows } = await client.query<{ id: string }>(
      `select r.id from ${table} r join ${table} me on me.id = $1 where ${where} order by r.position, r.created_at, r.id`,
      [id],
    );
    const ids = rows.map((r) => r.id);
    const from = ids.indexOf(id);
    const to = direction === "up" ? from - 1 : from + 1;
    if (from < 0 || to < 0 || to >= ids.length) return false;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    await client.query(
      `update ${table} r set position = v.position - 1 from unnest($1::uuid[]) with ordinality as v(id, position) where r.id = v.id`,
      [ids],
    );
    return true;
  });
}

// ---- Sold out in one branch ----

export type StockItem = { id: string; nameAr: string; sectionName: string; soldOut: boolean; everywhere: boolean };

/** The published menu as branch staff see it: what is out here, and what the owner marked out everywhere. */
export async function listStock(pool: Pool, establishmentId: string, branchId: string): Promise<StockItem[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ id: string; name_ar: string; section: string; here: boolean; everywhere: boolean }>(
      `select i.id, i.name_ar, s.name_ar as section,
              exists (select 1 from item_sold_out o where o.item_id = i.id and o.branch_id = $1 and o.until > now()) as here,
              coalesce(i.sold_out_until > now(), false) as everywhere
       from menu_items i join menu_sections s on s.id = i.section_id
       where i.status = 'published' order by s.position, s.created_at, i.position, i.created_at`,
      [branchId],
    );
    return rows.map((r) => ({ id: r.id, nameAr: r.name_ar, sectionName: r.section, soldOut: r.here || r.everywhere, everywhere: r.everywhere }));
  });
}

/** Marks an item out in one branch until its next business day starts, or back in. */
export async function setBranchSoldOut(pool: Pool, establishmentId: string, branchId: string, itemId: string, soldOut: boolean): Promise<boolean> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client) => {
      if (!soldOut) {
        await client.query("delete from item_sold_out where item_id = $1 and branch_id = $2", [itemId, branchId]);
        return true;
      }
      const { rowCount } = await client.query(
        `insert into item_sold_out (establishment_id, item_id, branch_id, until)
         select $1, $2, b.id, ((((now() at time zone b.timezone) - (b.business_day_starts_at - time '00:00'))::date + 1 + b.business_day_starts_at) at time zone b.timezone)
         from branches b where b.id = $3
         on conflict (item_id, branch_id) do update set until = excluded.until`,
        [establishmentId, itemId, branchId],
      );
      return rowCount === 1;
    });
  } catch (error) {
    if (isPgError(error, "23503")) return false;
    throw error;
  }
}

// ---- A list pasted from Excel ----

export type PasteResult = { sections: number; items: number };

/**
 * Adds pasted rows as drafts the owner publishes when ready. A section is found
 * by its exact name or created. One transaction: all rows or none.
 */
export async function addPastedItems(pool: Pool, establishmentId: string, rows: MenuTableRow[]): Promise<PasteResult> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const sections = await sectionIds(client, establishmentId, [...new Set(rows.map((r) => r.section))]);
    await client.query(
      `insert into menu_items (establishment_id, section_id, name_ar, name_en, description_ar, price, calories, position)
       select $1, l.section_id, l.name_ar, l.name_en, l.description_ar, l.price, l.calories,
              (select coalesce(max(m.position) + 1, 0) from menu_items m where m.section_id = l.section_id) + l.n
       from jsonb_to_recordset($2::jsonb) as l(section_id uuid, name_ar text, name_en text, description_ar text, price numeric, calories integer, n integer)`,
      [
        establishmentId,
        JSON.stringify(
          rows.map((r, n) => ({ section_id: sections.ids.get(r.section), name_ar: r.nameAr, name_en: r.nameEn, description_ar: r.descriptionAr, price: r.price, calories: r.calories, n })),
        ),
      ],
    );
    return { sections: sections.created, items: rows.length };
  });
}

async function sectionIds(client: PoolClient, establishmentId: string, names: string[]): Promise<{ ids: Map<string, string>; created: number }> {
  const existing = await client.query<{ id: string; name_ar: string }>("select id, name_ar from menu_sections where name_ar = any($1::text[]) order by position", [names]);
  const ids = new Map(existing.rows.map((r) => [r.name_ar, r.id]));
  let created = 0;
  for (const name of names) {
    if (ids.has(name)) continue;
    const { rows } = await client.query<{ id: string }>(
      `insert into menu_sections (establishment_id, name_ar, position)
       values ($1, $2, (select coalesce(max(position) + 1, 0) from menu_sections)) returning id`,
      [establishmentId, name],
    );
    ids.set(name, rows[0].id);
    created++;
  }
  return { ids, created };
}
