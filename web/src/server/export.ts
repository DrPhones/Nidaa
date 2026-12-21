import type { Pool, PoolClient } from "pg";
import { withDbContext } from "./db/tenant";

/** Rows kept per table in one export; the export says when a table was cut. */
export const MAX_EXPORT_ROWS = 100_000;

export type EstablishmentExport = {
  format_version: 1;
  exported_at: string;
  establishment: Record<string, unknown> | null;
  truncated: string[];
  [table: string]: unknown;
};

/**
 * Everything an establishment owns, for its owner (plan section 8: export on
 * request). Columns are listed one by one so that secrets never leave: no
 * customer ticket or card links, no key or screen token hashes, no webhook
 * secrets, no logo bytes. Runs under the establishment's row level security.
 */
export function exportEstablishment(pool: Pool, establishmentId: string): Promise<EstablishmentExport> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const truncated: string[] = [];
    const rows = async (name: string, sql: string): Promise<unknown[]> => {
      const { rows: result } = await client.query(`${sql} limit ${MAX_EXPORT_ROWS + 1}`);
      if (result.length > MAX_EXPORT_ROWS) {
        truncated.push(name);
        return result.slice(0, MAX_EXPORT_ROWS);
      }
      return result;
    };
    const one = async (sql: string) => (await client.query(sql)).rows[0] ?? null;

    return {
      format_version: 1,
      exported_at: new Date().toISOString(),
      establishment: await one(
        `select e.id, e.name, e.slug, e.created_at, e.google_review_url, e.brand_color, e.tagline, e.menu_layout, e.menu_theme,
                exists (select 1 from establishment_logos l where l.establishment_id = e.id) as has_logo
         from establishments e`,
      ),
      branches: await rows(
        "branches",
        `select id, name, timezone, business_day_starts_at, created_at,
                maps_url, latitude::text as latitude, longitude::text as longitude, street, district, city
         from branches order by created_at`,
      ),
      staff: await staff(client),
      menu_sections: await rows("menu_sections", "select id, name_ar, name_en, position, created_at from menu_sections order by position, created_at"),
      menu_items: await rows(
        "menu_items",
        `select id, section_id, name_ar, name_en, description_ar, description_en, price::text as price, calories, allergens,
                status, price_needs_review, sold_out_until, position, created_at, updated_at,
                exists (select 1 from menu_item_photos p where p.item_id = menu_items.id) as has_photo
         from menu_items order by position, created_at`,
      ),
      menu_item_options: await rows(
        "menu_item_options",
        "select id, item_id, kind, name_ar, name_en, price::text as price, position, created_at from menu_item_options order by item_id, kind, position",
      ),
      tickets: await rows(
        "tickets",
        `select id, branch_id, business_date, number, customer_name, note, external_ref, status, created_via, is_test,
                created_at, ready_at, seen_at, coming_at, handed_over_at, cancelled_at
         from tickets order by created_at desc`,
      ),
      ratings: await rows("ratings", "select id, ticket_id, stars, comment, created_at from ratings order by created_at desc"),
      loyalty_program: await one("select stamps_required, reward, active, updated_at from loyalty_programs"),
      loyalty_cards: await rows("loyalty_cards", "select id, code, created_at from loyalty_cards order by created_at"),
      loyalty_stamps: await rows("loyalty_stamps", "select card_id, ticket_id, created_at from loyalty_stamps order by created_at"),
      loyalty_redemptions: await rows(
        "loyalty_redemptions",
        "select id, card_id, stamps_used, reward, created_at from loyalty_redemptions order by created_at",
      ),
      screens: await rows("screens", "select id, branch_id, kind, name, created_at, revoked_at from screens order by created_at"),
      api_keys: await rows(
        "api_keys",
        "select id, branch_id, name, prefix, is_test, created_at, last_used_at, revoked_at from api_keys order by created_at",
      ),
      webhook_endpoints: await rows(
        "webhook_endpoints",
        "select id, url, is_test, created_at, disabled_at from webhook_endpoints order by created_at",
      ),
      menu_imports: await rows(
        "menu_imports",
        "select id, status, model, error_code, input_tokens, output_tokens, items_created, source, source_host, photos_attached, created_at, finished_at from menu_imports order by created_at",
      ),
      audit_events: await rows(
        "audit_events",
        "select id::text, action, target_id, details, created_at from audit_events order by created_at desc, id desc",
      ),
      truncated,
    };
  });
}

async function staff(client: PoolClient): Promise<unknown[]> {
  const { rows } = await client.query(
    `select u.email, m.role, m.branch_id, m.created_at
     from memberships m join app_users u on u.id = m.user_id
     order by m.created_at`,
  );
  return rows;
}
