import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { withTenant } from "../server/db/tenant";
import { TABLE_CODE } from "../server/orders";

/** A shop with a small menu, open for online orders, for integration tests. */
export type TestShop = {
  id: string;
  slug: string;
  branchId: string;
  otherBranchId: string;
  tableCode: string;
  latte: string;
  large: string;
  shot: string;
  oat: string;
  whole: string;
  cookie: string;
  draft: string;
};

let codes = 0;
export function tableCode(): string {
  const code = `T${String(++codes).padStart(3, "0")}${randomUUID().slice(0, 8)}`;
  if (!TABLE_CODE.test(code)) throw new Error(code);
  return code;
}

export async function newTestShop(pool: Pool): Promise<TestShop> {
  const id = randomUUID();
  const slug = `o-${id.slice(0, 8)}`;
  return withTenant(pool, id, async (c) => {
    const one = async (sql: string, params: unknown[]) => (await c.query<{ id: string }>(`${sql} returning id`, params)).rows[0].id;
    await c.query("insert into establishments (id, name, slug, business_kind) values ($1, 'كوفي الاختبار', $2, 'cafe')", [id, slug]);
    const branch = (name: string) =>
      one("insert into branches (establishment_id, name, orders_enabled, order_types) values ($1, $2, true, '{pickup,table,car}')", [id, name]);
    const branchId = await branch("النهضة");
    const otherBranchId = await branch("العليا");
    const code = tableCode();
    await c.query("insert into dining_tables (establishment_id, branch_id, label, code) values ($1, $2, '5', $3)", [id, branchId, code]);
    const section = await one("insert into menu_sections (establishment_id, name_ar) values ($1, 'قهوة')", [id]);
    const item = (name: string, en: string, price: string, status = "published") =>
      one("insert into menu_items (establishment_id, section_id, name_ar, name_en, price, status) values ($1, $2, $3, $4, $5, $6::menu_item_status)", [id, section, name, en, price, status]);
    const latte = await item("لاتيه", "Latte", "17.50");
    const cookie = await item("كوكيز", "Cookie", "9.00");
    const draft = await item("سري", "Secret", "1.00", "draft");
    const milk = await one("insert into menu_item_groups (establishment_id, item_id, name_ar, required) values ($1, $2, 'الحليب', true)", [id, latte]);
    const option = (kind: string, name: string, price: string, group: string | null = null) =>
      one("insert into menu_item_options (establishment_id, item_id, kind, name_ar, price, group_id) values ($1, $2, $3, $4, $5, $6)", [id, latte, kind, name, price, group]);
    return {
      id,
      slug,
      branchId,
      otherBranchId,
      tableCode: code,
      latte,
      cookie,
      draft,
      large: await option("size", "كبير", "22.00"),
      shot: await option("addon", "شوت إضافي", "3.00"),
      whole: await option("choice", "كامل الدسم", "0.00", milk),
      oat: await option("choice", "شوفان", "2.50", milk),
    };
  });
}
