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
        `select e.id, e.name, e.slug, e.created_at, e.google_review_url, e.brand_color, e.tagline, e.menu_layout, e.menu_theme, e.business_kind,
                exists (select 1 from establishment_logos l where l.establishment_id = e.id) as has_logo
         from establishments e`,
      ),
      branches: await rows(
        "branches",
        `select id, name, timezone, business_day_starts_at, created_at,
                orders_enabled, order_types, auto_accept, prep_minutes, hours, closed_at,
                maps_url, latitude::text as latitude, longitude::text as longitude, street, district, city
         from branches order by created_at`,
      ),
      staff: await staff(client),
      menu_sections: await rows("menu_sections", "select id, name_ar, name_en, position, created_at from menu_sections order by position, created_at"),
      menu_items: await rows(
        "menu_items",
        `select id, section_id, name_ar, name_en, description_ar, description_en, price::text as price, calories, allergens, badges,
                status, price_needs_review, sold_out_until, position, created_at, updated_at,
                exists (select 1 from menu_item_photos p where p.item_id = menu_items.id) as has_photo
         from menu_items order by position, created_at`,
      ),
      menu_item_options: await rows(
        "menu_item_options",
        "select id, item_id, group_id, kind, name_ar, name_en, price::text as price, position, created_at from menu_item_options order by item_id, kind, position",
      ),
      menu_item_groups: await rows(
        "menu_item_groups",
        "select id, item_id, name_ar, name_en, required, max_choices, position, created_at from menu_item_groups order by item_id, position",
      ),
      item_sold_out: await rows("item_sold_out", "select branch_id, item_id, until from item_sold_out order by branch_id, item_id"),
      dining_tables: await rows("dining_tables", "select id, branch_id, label, created_at, removed_at from dining_tables order by created_at"),
      service_calls: await rows("service_calls", "select id, branch_id, table_id, kind, created_at, done_at from service_calls order by created_at"),
      tickets: await rows(
        "tickets",
        `select id, branch_id, business_date, number, customer_name, note, external_ref, status, created_via, is_test,
                order_type, table_label, car_details, subtotal::text as subtotal, discount::text as discount, total::text as total, promo_code,
                accepted_at, wanted_at, arrived_at, paid_at, paid_method, cancel_reason, created_at, ready_at, seen_at, coming_at, handed_over_at, cancelled_at
         from tickets order by created_at desc`,
      ),
      ticket_items: await rows(
        "ticket_items",
        "select ticket_id, item_id, name_ar, name_en, options, quantity, unit_price::text as unit_price from ticket_items order by ticket_id, position",
      ),
      ratings: await rows("ratings", "select id, ticket_id, stars, comment, created_at from ratings order by created_at desc"),
      loyalty_program: await one("select kind, stamps_required, points_per_riyal::text as points_per_riyal, reward, active, updated_at from loyalty_programs"),
      loyalty_cards: await rows("loyalty_cards", "select id, code, created_at from loyalty_cards order by created_at"),
      loyalty_stamps: await rows("loyalty_stamps", "select card_id, ticket_id, kind, units, created_at from loyalty_stamps order by created_at"),
      loyalty_redemptions: await rows(
        "loyalty_redemptions",
        "select id, card_id, kind, stamps_used, reward, created_at from loyalty_redemptions order by created_at",
      ),
      promo_codes: await rows(
        "promo_codes",
        `select id, code, kind, value::text as value, min_total::text as min_total, max_discount::text as max_discount, ends_at, max_uses, uses, active, created_at
         from promo_codes order by created_at`,
      ),
      campaigns: await rows("campaigns", "select id, title, body, recipients, sent, created_at from campaigns order by created_at"),
      subscription: await one("select plan_id, status, period_ends_on from subscriptions"),
      invoices: await rows("invoices", "select number, description, amount::text as amount, issued_on, due_on, paid_at, void_at from platform_invoices order by number"),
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
