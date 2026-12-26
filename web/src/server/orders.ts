import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { ORDER_TYPES, type OrderType } from "@/lib/business-kind";
import {
  MAX_CART_LINES,
  MAX_EXTRAS_PER_LINE,
  MAX_LINE_QUANTITY,
  formatHalalas,
  priceCart,
  type Catalogue,
  type CartLine,
} from "@/lib/cart";
import { openState, parseHours, type OpenState } from "@/lib/hours";
import { enterTenant, isPgError, withDbContext } from "./db/tenant";
import { findPromo, promoDiscount, type PromoProblem } from "./promos";
import { overPublicLimit } from "./public-rate";
import {
  BUSINESS_DATE,
  SCOPE_SQL,
  TICKET_COLUMNS,
  releasePromo,
  scopeParams,
  toTicket,
  withTicketToken,
  type PaidMethod,
  type TicketRow,
  type TicketScope,
  type TransitionResult,
} from "./tickets";
import { enqueueTicketEvent } from "./webhooks";

/**
 * Online ordering. The browser sends only ids and quantities; the server reads
 * the shop from the page's address, and prices, availability, opening hours,
 * tables and promo codes from the database, in one transaction with the order.
 */

/** Orders one branch may have waiting for acceptance. More than this is a flood, not a rush. */
export const MAX_UNACCEPTED = 60;
/** An order nobody accepted for this long is over: it stops counting, and the hourly job cancels it. */
export const UNANSWERED_HOURS = 12;
export const MAX_WAIT_MINUTES = 180;

const SLUG = /^[a-z0-9][a-z0-9-]{2,39}$/;
export const TABLE_CODE = /^[A-Za-z0-9_-]{12}$/;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const placeOrderSchema = z.object({
  key: z.uuid(),
  branchId: z.uuid(),
  type: z.enum(ORDER_TYPES),
  tableCode: z.string().regex(TABLE_CODE).nullish(),
  lines: z
    .array(
      z.object({
        itemId: z.uuid(),
        sizeId: z.uuid().nullable(),
        addonIds: z.array(z.uuid()).max(MAX_EXTRAS_PER_LINE),
        quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
      }),
    )
    .min(1)
    .max(MAX_CART_LINES),
  name: optionalText(60),
  car: optionalText(80),
  note: optionalText(200),
  /** Minutes from now; 0 or missing means as soon as possible. */
  inMinutes: z.number().int().min(0).max(MAX_WAIT_MINUTES).default(0),
  promo: optionalText(20),
  /** What the customer saw, in halalas. A different total is shown to them before anything is sent. */
  expectedTotal: z.number().int().min(0),
  lang: z.enum(["ar", "en"]).default("ar"),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export type PlaceOrderResult =
  | { ok: true; token: string; number: string }
  | {
      ok: false;
      reason:
        | "not_found"
        | "not_enabled"
        | "closed"
        | "paused"
        | "busy"
        | "type_not_allowed"
        | "bad_table"
        | "car_required"
        | "unavailable"
        | "price_changed"
        | "rate_limited";
      /** price_changed: today's total in halalas. */
      total?: number;
    }
  | { ok: false; reason: "promo"; problem: PromoProblem };

type BranchRow = {
  id: string;
  name: string;
  timezone: string;
  orders_enabled: boolean;
  order_types: OrderType[];
  auto_accept: boolean;
  paused: boolean;
  prep_minutes: number | null;
  hours: unknown;
};

const BRANCH_COLUMNS = `b.id, b.name, b.timezone, b.orders_enabled, b.order_types, b.auto_accept, b.prep_minutes, b.hours,
  coalesce(b.orders_paused_until > now(), false) as paused`;

/** Opens the shop behind `slug` for one public request. Null when there is no such shop, or it is not serving. */
export async function withPublicShop<T>(
  pool: Pool,
  slug: string,
  work: (client: PoolClient, establishmentId: string) => Promise<T>,
): Promise<T | null> {
  if (!SLUG.test(slug)) return null;
  return withDbContext(pool, { publicSlug: slug }, async (client) => {
    const { rows } = await client.query<{ id: string }>("select id from establishments where slug = $1", [slug]);
    if (!rows[0]) return null;
    await enterTenant(client, rows[0].id);
    return work(client, rows[0].id);
  });
}

type MenuRow = { id: string; name_ar: string; name_en: string | null; price: string };
type OptionRow = { id: string; item_id: string; kind: "size" | "addon" | "choice"; group_id: string | null; name_ar: string; name_en: string | null; price: string };
type GroupRow = { id: string; item_id: string; name_ar: string; required: boolean; max_choices: number };

/** The ordered items as they can be ordered in this branch now: published, not sold out here, with their options. */
async function orderableItems(client: PoolClient, branchId: string, itemIds: string[]) {
  const items = await client.query<MenuRow>(
    `select i.id, i.name_ar, i.name_en, i.price from menu_items i
     where i.id = any($1::uuid[]) and i.status = 'published' and coalesce(i.sold_out_until, '-infinity') <= now()
       and not exists (select 1 from item_sold_out s where s.item_id = i.id and s.branch_id = $2 and s.until > now())`,
    [itemIds, branchId],
  );
  const options = await client.query<OptionRow>(
    `select id, item_id, kind, group_id, name_ar, name_en, price from menu_item_options
     where item_id = any($1::uuid[]) order by position, created_at`,
    [itemIds],
  );
  const groups = await client.query<GroupRow>(
    "select id, item_id, name_ar, required, max_choices from menu_item_groups where item_id = any($1::uuid[]) order by position, created_at",
    [itemIds],
  );
  const option = (o: OptionRow) => ({ id: o.id, name: o.name_ar, price: o.price });
  const catalogue: Catalogue = {};
  for (const item of items.rows) {
    const own = options.rows.filter((o) => o.item_id === item.id);
    catalogue[item.id] = {
      name: item.name_ar,
      price: item.price,
      sizes: own.filter((o) => o.kind === "size").map(option),
      addons: own.filter((o) => o.kind === "addon").map(option),
      groups: groups.rows
        .filter((g) => g.item_id === item.id)
        .map((g) => ({ id: g.id, name: g.name_ar, required: g.required, max: g.max_choices, choices: own.filter((o) => o.group_id === g.id).map(option) })),
    };
  }
  return { catalogue, items: new Map(items.rows.map((i) => [i.id, i])), options: new Map(options.rows.map((o) => [o.id, o])) };
}

/**
 * The next number the shop did not give itself (A1, A2, …), for this branch and
 * business day. The counter row stays locked until the transaction ends, so two
 * orders at once get two numbers; a number a cashier typed by hand is skipped.
 */
export async function nextOrderNumber(client: PoolClient, establishmentId: string, branchId: string): Promise<string> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { rows } = await client.query<{ n: number; taken: boolean }>(
      `with next as (
         insert into order_counters as c (establishment_id, branch_id, business_date, last_number)
         select $1, b.id, ${BUSINESS_DATE}, 1 from branches b where b.id = $2
         on conflict (branch_id, business_date) do update set last_number = c.last_number + 1
         returning business_date, last_number
       )
       select n.last_number as n,
              exists (select 1 from tickets t where t.branch_id = $2 and t.business_date = n.business_date
                        and t.number = 'A' || n.last_number and not t.is_test and t.status <> 'cancelled') as taken
       from next n`,
      [establishmentId, branchId],
    );
    if (!rows[0].taken) return `A${rows[0].n}`;
  }
  throw new Error("no free order number");
}

export async function placeOrder(pool: Pool, slug: string, input: PlaceOrderInput, visitor: (establishmentId: string) => Buffer): Promise<PlaceOrderResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      return (await withPublicShop(pool, slug, (client, id) => placeInShop(client, id, input, visitor(id)))) ?? { ok: false, reason: "not_found" };
    } catch (error) {
      // The same order sent twice at once, or a cashier typed our number in between: read or try again.
      if (isPgError(error, "23505") && attempt < 3) continue;
      throw error;
    }
  }
}

async function placeInShop(client: PoolClient, establishmentId: string, input: PlaceOrderInput, visitor: Buffer): Promise<PlaceOrderResult> {
  const sent = await client.query<{ public_token: string; number: string }>("select public_token, number from tickets where placed_key = $1", [input.key]);
  if (sent.rows[0]) return { ok: true, token: sent.rows[0].public_token, number: sent.rows[0].number };
  if (await overPublicLimit(client, establishmentId, "order", visitor)) return { ok: false, reason: "rate_limited" };

  const { rows } = await client.query<BranchRow>(`select ${BRANCH_COLUMNS} from branches b where b.id = $1 and b.closed_at is null`, [input.branchId]);
  const branch = rows[0];
  if (!branch || !branch.orders_enabled) return { ok: false, reason: "not_enabled" };
  if (branch.paused) return { ok: false, reason: "paused" };
  if (!branch.order_types.includes(input.type)) return { ok: false, reason: "type_not_allowed" };
  const hours = parseHours(branch.hours);
  const wanted = new Date(Date.now() + input.inMinutes * 60_000);
  if (!openState(hours, new Date(), branch.timezone).open || !openState(hours, wanted, branch.timezone).open) return { ok: false, reason: "closed" };
  if (input.type === "car" && !input.car) return { ok: false, reason: "car_required" };

  let table: { id: string; label: string } | null = null;
  if (input.type === "table") {
    const found = await client.query<{ id: string; label: string }>(
      "select id, label from dining_tables where code = $1 and branch_id = $2 and removed_at is null",
      [input.tableCode ?? "", branch.id],
    );
    table = found.rows[0] ?? null;
    if (!table) return { ok: false, reason: "bad_table" };
  }

  const open = await client.query<{ n: number }>(`select count(*)::int as n from tickets where branch_id = $1 and status = 'placed' and created_at > now() - interval '${UNANSWERED_HOURS} hours'`,
    [branch.id],
  );
  if (open.rows[0].n >= MAX_UNACCEPTED) return { ok: false, reason: "busy" };

  const lines: CartLine[] = input.lines.map((line) => ({ ...line, addonIds: [...new Set(line.addonIds)] }));
  const { catalogue, items, options } = await orderableItems(client, branch.id, [...new Set(lines.map((line) => line.itemId))]);
  const priced = priceCart(lines, catalogue);
  if (priced.lines.length !== lines.length) return { ok: false, reason: "unavailable" };

  let discount = 0;
  if (input.promo) {
    const promo = await findPromo(client, input.promo, priced.total);
    if (!promo.ok) return { ok: false, reason: "promo", problem: promo.problem };
    discount = promoDiscount(promo.promo, priced.total);
  }
  const total = priced.total - discount;
  if (total !== input.expectedTotal) return { ok: false, reason: "price_changed", total };

  if (input.promo) {
    // Counted under the row's own limit (a check in the table), so the last use goes to one order only.
    const used = await client.query(
      "update promo_codes set uses = uses + 1 where code = $1 and active and (max_uses is null or uses < max_uses)",
      [input.promo.toUpperCase()],
    );
    if (used.rowCount !== 1) return { ok: false, reason: "promo", problem: "used_up" };
  }

  const number = await nextOrderNumber(client, establishmentId, branch.id);
  const created = await client.query<{ id: string; public_token: string }>(
    `insert into tickets
       (establishment_id, branch_id, business_date, number, customer_name, note, public_token, created_via, status, accepted_at,
        order_type, table_id, table_label, car_details, subtotal, discount, total, promo_code, wanted_at, lang, placed_key)
     select $1, b.id, ${BUSINESS_DATE}, $3, $4, $5, $6, 'online', case when $7 then 'waiting' else 'placed' end::ticket_status,
            case when $7 then now() end, $8, $9, $10, $11, $12::numeric, $13::numeric, $14::numeric, $15,
            case when $16 > 0 then now() + make_interval(mins => $16) end, $17, $18
     from branches b where b.id = $2
     returning id, public_token`,
    [
      establishmentId,
      branch.id,
      number,
      input.name,
      input.note,
      randomBytes(16).toString("base64url"),
      branch.auto_accept,
      input.type,
      table?.id ?? null,
      table?.label ?? null,
      input.type === "car" ? input.car : null,
      formatHalalas(priced.total),
      formatHalalas(discount),
      formatHalalas(total),
      input.promo?.toUpperCase() ?? null,
      input.inMinutes,
      input.lang,
      input.key,
    ],
  );
  const ticket = created.rows[0];
  await client.query(
    `insert into ticket_items (establishment_id, ticket_id, item_id, position, name_ar, name_en, options, unit_price, quantity)
     select $1, $2, l.item_id, l.position, l.name_ar, l.name_en, l.options, l.unit_price, l.quantity
     from jsonb_to_recordset($3::jsonb) as l(item_id uuid, position smallint, name_ar text, name_en text, options jsonb, unit_price numeric, quantity smallint)`,
    [
      establishmentId,
      ticket.id,
      JSON.stringify(
        priced.lines.map((line, position) => {
          const item = items.get(line.itemId)!;
          const size = line.sizeId ? options.get(line.sizeId) : null;
          const hasSizes = catalogue[line.itemId].sizes.length > 0;
          const extras = [...options.values()].filter((o) => line.addonIds.includes(o.id));
          const named = [...(size ? [size] : hasSizes ? [BASE_SIZE] : []), ...extras];
          return {
            item_id: item.id,
            position,
            name_ar: item.name_ar,
            name_en: item.name_en,
            options: named.map((o) => ({ ar: o.name_ar, en: o.name_en })),
            unit_price: formatHalalas(line.unit),
            quantity: line.quantity,
          };
        }),
      ),
    ],
  );
  await enqueueTicketEvent(client, ticket.id, branch.auto_accept ? "ticket.accepted" : "ticket.placed");
  return { ok: true, token: ticket.public_token, number };
}

/** The item's own price when it also has sizes, named as on the menu. */
const BASE_SIZE = { name_ar: "عادي", name_en: "Regular" };

// ---- What the menu page needs to offer ordering ----

export type OrderingBranch = {
  id: string;
  name: string;
  state: OpenState;
  paused: boolean;
  types: OrderType[];
  prepMinutes: number | null;
  /** Items sold out in this branch only. */
  soldOut: string[];
};
export type Ordering = {
  branches: OrderingBranch[];
  /** Set when the visitor scanned a table's code. */
  table: { code: string; label: string; branchId: string; ordersHere: boolean } | null;
  /** The shop has an active stamp or points programme. */
  loyalty: { kind: "stamps" | "points"; required: number; reward: string } | null;
  promos: boolean;
};

/** Branches that take online orders now or later today, and the table behind `tableCode`. */
export async function getOrdering(pool: Pool, slug: string, tableCode: string | null): Promise<Ordering | null> {
  return withPublicShop(pool, slug, async (client) => {
    const { rows: branches } = await client.query<BranchRow & { sold_out: string[] | null }>(
      `select ${BRANCH_COLUMNS},
              (select array_agg(s.item_id) from item_sold_out s where s.branch_id = b.id and s.until > now()) as sold_out
       from branches b where b.closed_at is null order by b.created_at`,
    );
    const table =
      tableCode && TABLE_CODE.test(tableCode)
        ? (
            await client.query<{ code: string; label: string; branch_id: string }>(
              "select code, label, branch_id from dining_tables where code = $1 and removed_at is null",
              [tableCode],
            )
          ).rows[0]
        : undefined;
    const extras = await client.query<{ kind: "stamps" | "points" | null; required: number | null; reward: string | null; promos: boolean }>(
      `select lp.kind, lp.stamps_required as required, lp.reward,
              exists (select 1 from promo_codes p where p.active and coalesce(p.ends_at, 'infinity') > now()) as promos
       from (select 1) one left join loyalty_programs lp on lp.active`,
    );
    const x = extras.rows[0];
    const now = new Date();
    const at = table && branches.find((b) => b.id === table.branch_id);
    return {
      branches: branches
        .filter((b) => b.orders_enabled)
        .map((b) => ({
          id: b.id,
          name: b.name,
          state: openState(parseHours(b.hours), now, b.timezone),
          paused: b.paused,
          types: ORDER_TYPES.filter((t) => b.order_types.includes(t)),
          prepMinutes: b.prep_minutes,
          soldOut: b.sold_out ?? [],
        })),
      table: table && at ? { code: table.code, label: table.label, branchId: table.branch_id, ordersHere: at.orders_enabled && at.order_types.includes("table") } : null,
      loyalty: x.kind && x.required && x.reward ? { kind: x.kind, required: x.required, reward: x.reward } : null,
      promos: x.promos,
    };
  });
}

export type PromoCheck = { ok: true; discount: number } | { ok: false; problem: PromoProblem | "rate_limited" | "not_found" };

/** Shows the customer what a code is worth before they order. The order itself checks it again. */
export async function checkPromo(pool: Pool, slug: string, code: string, subtotal: number, visitor: (establishmentId: string) => Buffer): Promise<PromoCheck> {
  const result = await withPublicShop(pool, slug, async (client, id): Promise<PromoCheck> => {
    if (await overPublicLimit(client, id, "promo", visitor(id))) return { ok: false, problem: "rate_limited" };
    const promo = await findPromo(client, code, subtotal);
    return promo.ok ? { ok: true, discount: promoDiscount(promo.promo, subtotal) } : { ok: false, problem: promo.problem };
  });
  return result ?? { ok: false, problem: "not_found" };
}

// ---- The customer, from their order page ----

/** The customer changes their mind before the shop accepts. */
export async function cancelPlacedOrder(pool: Pool, token: string): Promise<boolean> {
  const done = await withTicketToken(pool, token, async (client, ticket) => {
    const { rows } = await client.query<{ promo_code: string | null }>(
      "update tickets set status = 'cancelled', cancelled_at = now() where id = $1 and status = 'placed' returning promo_code",
      [ticket.id],
    );
    if (!rows[0]) return false;
    await releasePromo(client, rows[0].promo_code);
    await enqueueTicketEvent(client, ticket.id, "ticket.cancelled");
    return true;
  });
  return done ?? false;
}

/** "I am outside": the cashier sees it on the car order. */
export async function markArrived(pool: Pool, token: string): Promise<boolean> {
  const done = await withTicketToken(pool, token, async (client, ticket) => {
    const { rowCount } = await client.query(
      "update tickets set arrived_at = coalesce(arrived_at, now()) where id = $1 and order_type = 'car' and status in ('waiting', 'ready', 'seen')",
      [ticket.id],
    );
    return rowCount === 1;
  });
  return done ?? false;
}

// ---- The shop ----

/** Accepts an online order: it joins the orders being prepared. Accepting twice changes nothing. */
export async function acceptOrder(pool: Pool, establishmentId: string, ticketId: string, scope?: TicketScope): Promise<TransitionResult> {
  return withDbContext(pool, { establishmentId }, async (client): Promise<TransitionResult> => {
    const updated = await client.query<TicketRow>(
      `update tickets t set status = 'waiting', accepted_at = now()
       where t.id = $1 and t.status = 'placed' and ${SCOPE_SQL} returning ${TICKET_COLUMNS}`,
      [ticketId, ...scopeParams(scope)],
    );
    if (updated.rows[0]) {
      await enqueueTicketEvent(client, ticketId, "ticket.accepted");
      return { ok: true, changed: true, ticket: toTicket(updated.rows[0]) };
    }
    const current = await client.query<TicketRow>(`select ${TICKET_COLUMNS} from tickets t where t.id = $1 and ${SCOPE_SQL}`, [ticketId, ...scopeParams(scope)]);
    if (!current.rows[0]) return { ok: false, reason: "not_found" };
    return current.rows[0].status === "cancelled" ? { ok: false, reason: "invalid_state" } : { ok: true, changed: false, ticket: toTicket(current.rows[0]) };
  });
}

/** Records how an order was paid at the counter, or clears a mistake. An online payment cannot be changed by hand. */
export async function setPaid(
  pool: Pool,
  establishmentId: string,
  ticketId: string,
  method: Exclude<PaidMethod, "online"> | null,
  scope?: TicketScope,
  /** Who pressed, for the audit log when a recorded payment is changed. */
  actingUserId?: string,
): Promise<boolean> {
  return withDbContext(pool, { establishmentId, userId: actingUserId }, async (client) => {
    const { rowCount } = await client.query(
      `update tickets t set paid_method = $4, paid_at = case when $4::text is null then null else now() end
       where t.id = $1 and ${SCOPE_SQL} and t.status not in ('placed', 'cancelled') and t.paid_method is distinct from 'online'`,
      [ticketId, ...scopeParams(scope), method],
    );
    return rowCount === 1;
  });
}
