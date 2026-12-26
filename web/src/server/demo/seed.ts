import { createHash, randomBytes, randomInt } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { MemberRole } from "../auth/sessions";
import { withDbContext } from "../db/tenant";
import { overPublicLimit } from "../public-rate";
import { DEMO_SHOPS, type DemoKey, type DemoShop } from "./data";
import { DEMO_CARDS, liveOrders, pastOrders, type DemoOrder } from "./history";
import { restoreDemoPhotos } from "./photos";

/**
 * Builds the demo shops and puts them back to their start. Ids, table codes
 * and screen links are derived from the shop's name, so a link opened before a
 * reset still works after it. They are public on purpose: a demo shop holds
 * nothing real, and what reaches outside it is closed (see `blockedReason`).
 */

const digest = (text: string) => createHash("sha256").update(`demo:${text}`).digest();

/** A fixed, valid (version 4 shaped) UUID for a name. */
export function demoId(shop: string, name: string): string {
  const b = Buffer.from(digest(`${shop}:${name}`).subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = b.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
export const demoScreenToken = (shop: string, kind: DemoScreen) => digest(`${shop}:screen:${kind}`).subarray(0, 24).toString("base64url");
export const demoTableCode = (shop: string, branch: string, label: string) => digest(`${shop}:table:${branch}:${label}`).subarray(0, 9).toString("base64url");
export type DemoScreen = "kitchen" | "waiting" | "counter";
const SCREENS: { kind: DemoScreen; name: string }[] = [
  { kind: "kitchen", name: "شاشة التحضير" },
  { kind: "waiting", name: "شاشة الصالة" },
  { kind: "counter", name: "شاشة الكاشير" },
];

export type DemoRole = Extract<MemberRole, "owner" | "cashier">;
/** .invalid never receives mail, so nobody can sign in to these by e-mail code. */
const demoEmail = (slug: string, role: DemoRole) => `${role}@${slug}.invalid`;

/** Older than this without anyone working in it, a demo shop is put back before the next visitor sees it. */
const STALE_MINUTES = 45;

type DemoUser = { role: DemoRole; id: string };
const demoUsers = (pool: Pool, shop: DemoShop): Promise<DemoUser[]> =>
  Promise.all(
    (["owner", "cashier"] as const).map(async (role) => ({ role, id: (await pool.query<{ id: string }>("select auth_upsert_user($1) as id", [demoEmail(shop.slug, role)])).rows[0].id })),
  );

/** The shop's two shared accounts, exactly: put back if one is missing or was changed. */
async function writeMembers(client: PoolClient, establishmentId: string, shop: DemoShop, users: DemoUser[]): Promise<void> {
  await client.query("delete from memberships where establishment_id = $1 and not (user_id = any($2::uuid[]))", [establishmentId, users.map((u) => u.id)]);
  for (const user of users) {
    await client.query(
      `insert into memberships (establishment_id, user_id, role, branch_id) values ($1, $2, $3, $4)
       on conflict (establishment_id, user_id) do update set role = excluded.role, branch_id = excluded.branch_id`,
      [establishmentId, user.id, user.role, user.role === "owner" ? null : demoId(shop.slug, "branch:main")],
    );
  }
}

async function createShop(pool: Pool, shop: DemoShop, users: DemoUser[]): Promise<void> {
  const establishmentId = demoId(shop.slug, "shop");
  await withDbContext(pool, { establishmentId }, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended('demo:' || $1, 0))", [establishmentId]);
    const created = await client.query("insert into establishments (id, name, slug, business_kind, is_demo) values ($1, $2, $3, $4, true) on conflict (id) do nothing", [
      establishmentId,
      shop.name,
      shop.slug,
      shop.kind,
    ]);
    if (created.rowCount !== 1) return;
    await writeBranches(client, establishmentId, shop);
    await writeMembers(client, establishmentId, shop, users);
  });
}

async function writeBranches(client: PoolClient, establishmentId: string, shop: DemoShop): Promise<void> {
  for (const b of shop.branches) {
    // No opening hours: the demo is shown at any hour, and a closed branch would refuse the order.
    await client.query(
      `insert into branches (id, establishment_id, name, district, city, orders_enabled, order_types, prep_minutes, hours)
       values ($1, $2, $3, $4, $5, true, $6, $7, null)
       on conflict (id) do update set name = excluded.name, district = excluded.district, city = excluded.city, orders_enabled = true,
         order_types = excluded.order_types, prep_minutes = excluded.prep_minutes, hours = null, auto_accept = false, orders_paused_until = null, closed_at = null,
         timezone = 'Asia/Riyadh', business_day_starts_at = '04:00'`,
      [demoId(shop.slug, `branch:${b.key}`), establishmentId, b.name, b.district, b.city, b.orderTypes, b.prepMinutes],
    );
  }
}

async function writeMenu(client: PoolClient, establishmentId: string, shop: DemoShop): Promise<void> {
  const id = (name: string) => demoId(shop.slug, name);
  const sections = shop.sections.map((s, position) => ({ id: id(`section:${s.key}`), name_ar: s.ar, name_en: s.en, position }));
  const items = shop.sections.flatMap((s) =>
    s.items.map((i, position) => ({
      id: id(`item:${i.key}`),
      section_id: id(`section:${s.key}`),
      name_ar: i.ar,
      name_en: i.en,
      description_ar: i.about?.ar ?? null,
      description_en: i.about?.en ?? null,
      price: i.price,
      calories: i.calories ?? null,
      allergens: i.allergens ?? [],
      badges: i.badges ?? [],
      position,
    })),
  );
  const groups = shop.sections.flatMap((s) =>
    s.items.flatMap((i) =>
      (i.groups ?? []).map((g, position) => ({ id: id(`group:${i.key}:${g.en}`), item_id: id(`item:${i.key}`), name_ar: g.ar, name_en: g.en, required: g.required, max_choices: g.max, position })),
    ),
  );
  const options = shop.sections.flatMap((s) =>
    s.items.flatMap((i) => [
      ...(i.sizes ?? []).map((o, position) => ({ item_id: id(`item:${i.key}`), group_id: null as string | null, kind: "size", name_ar: o.ar, name_en: o.en, price: o.price, position })),
      ...(i.addons ?? []).map((o, position) => ({ item_id: id(`item:${i.key}`), group_id: null as string | null, kind: "addon", name_ar: o.ar, name_en: o.en, price: o.price, position })),
      ...(i.groups ?? []).flatMap((g) =>
        g.choices.map((o, position) => ({ item_id: id(`item:${i.key}`), group_id: id(`group:${i.key}:${g.en}`), kind: "choice", name_ar: o.ar, name_en: o.en, price: o.price ?? "0", position })),
      ),
    ]),
  );
  await client.query(
    `insert into menu_sections (id, establishment_id, name_ar, name_en, position)
     select s.id, $1, s.name_ar, s.name_en, s.position from jsonb_to_recordset($2::jsonb) as s(id uuid, name_ar text, name_en text, position integer)
     on conflict (id) do update set name_ar = excluded.name_ar, name_en = excluded.name_en, position = excluded.position`,
    [establishmentId, JSON.stringify(sections)],
  );
  // Known items are written over, not deleted: their photos stay with them.
  await client.query("delete from menu_items where establishment_id = $1 and not (id = any($2::uuid[]))", [establishmentId, items.map((i) => i.id)]);
  await client.query(
    `insert into menu_items (id, establishment_id, section_id, name_ar, name_en, description_ar, description_en, price, calories, allergens, badges, position, status)
     select i.id, $1, i.section_id, i.name_ar, i.name_en, i.description_ar, i.description_en, i.price, i.calories,
            array(select jsonb_array_elements_text(i.allergens)), array(select jsonb_array_elements_text(i.badges)), i.position, 'published'
     from jsonb_to_recordset($2::jsonb) as i(id uuid, section_id uuid, name_ar text, name_en text, description_ar text, description_en text,
                                             price numeric, calories integer, allergens jsonb, badges jsonb, position integer)
     on conflict (id) do update set section_id = excluded.section_id, name_ar = excluded.name_ar, name_en = excluded.name_en,
       description_ar = excluded.description_ar, description_en = excluded.description_en, price = excluded.price, calories = excluded.calories,
       allergens = excluded.allergens, badges = excluded.badges, position = excluded.position, status = 'published', price_needs_review = false, sold_out_until = null`,
    [establishmentId, JSON.stringify(items)],
  );
  await client.query("delete from menu_sections where establishment_id = $1 and not (id = any($2::uuid[]))", [establishmentId, sections.map((s) => s.id)]);
  await client.query("delete from menu_item_options where establishment_id = $1", [establishmentId]);
  await client.query("delete from menu_item_groups where establishment_id = $1", [establishmentId]);
  await client.query(
    `insert into menu_item_groups (id, establishment_id, item_id, name_ar, name_en, required, max_choices, position)
     select g.id, $1, g.item_id, g.name_ar, g.name_en, g.required, g.max_choices, g.position
     from jsonb_to_recordset($2::jsonb) as g(id uuid, item_id uuid, name_ar text, name_en text, required boolean, max_choices smallint, position integer)`,
    [establishmentId, JSON.stringify(groups)],
  );
  await client.query(
    `insert into menu_item_options (establishment_id, item_id, group_id, kind, name_ar, name_en, price, position)
     select $1, o.item_id, o.group_id, o.kind, o.name_ar, o.name_en, o.price, o.position
     from jsonb_to_recordset($2::jsonb) as o(item_id uuid, group_id uuid, kind text, name_ar text, name_en text, price numeric, position integer)`,
    [establishmentId, JSON.stringify(options)],
  );
}

async function writeSettings(client: PoolClient, establishmentId: string, shop: DemoShop): Promise<void> {
  const branchIds = shop.branches.map((b) => demoId(shop.slug, `branch:${b.key}`));
  await client.query(
    `update establishments set name = $2, business_kind = $3, tagline = $4, brand_color = $5, menu_layout = $6, menu_theme = $7,
            google_review_url = null, deletion_requested_at = null, demo_reset_at = now()
     where id = $1 and is_demo`,
    [establishmentId, shop.name, shop.kind, shop.tagline, shop.color, shop.style.layout, shop.style.theme],
  );
  await writeBranches(client, establishmentId, shop);
  await client.query("update branches set closed_at = now(), orders_enabled = false where establishment_id = $1 and closed_at is null and not (id = any($2::uuid[]))", [establishmentId, branchIds]);

  const tables = shop.branches.flatMap((b) =>
    b.tables.map((label) => ({ id: demoId(shop.slug, `table:${b.key}:${label}`), branch_id: demoId(shop.slug, `branch:${b.key}`), label, code: demoTableCode(shop.slug, b.key, label) })),
  );
  // All are taken away first, so a table a visitor renamed cannot hold a name another one needs back.
  await client.query("update dining_tables set removed_at = now() where establishment_id = $1 and removed_at is null", [establishmentId]);
  await client.query(
    `insert into dining_tables (id, establishment_id, branch_id, label, code)
     select t.id, $1, t.branch_id, t.label, t.code from jsonb_to_recordset($2::jsonb) as t(id uuid, branch_id uuid, label text, code text)
     on conflict (id) do update set label = excluded.label, removed_at = null`,
    [establishmentId, JSON.stringify(tables)],
  );

  const screens = SCREENS.map((s) => ({ ...s, id: demoId(shop.slug, `screen:${s.kind}`), hash: createHash("sha256").update(demoScreenToken(shop.slug, s.kind)).digest("hex") }));
  await client.query("update screens set revoked_at = now() where establishment_id = $1 and revoked_at is null and not (id = any($2::uuid[]))", [establishmentId, screens.map((s) => s.id)]);
  await client.query(
    `insert into screens (id, establishment_id, branch_id, kind, name, token_hash)
     select s.id, $1, $3, s.kind, s.name, decode(s.hash, 'hex') from jsonb_to_recordset($2::jsonb) as s(id uuid, kind text, name text, hash text)
     on conflict (id) do update set branch_id = excluded.branch_id, name = excluded.name, token_hash = excluded.token_hash, revoked_at = null`,
    [establishmentId, JSON.stringify(screens), branchIds[0]],
  );

  await client.query("delete from promo_codes where establishment_id = $1", [establishmentId]);
  await client.query("insert into promo_codes (establishment_id, code, kind, value, min_total, max_discount) values ($1, $2, $3, $4, $5, $6)", [
    establishmentId,
    shop.promo.code,
    shop.promo.kind,
    shop.promo.value,
    shop.promo.minTotal,
    shop.promo.maxDiscount,
  ]);
  await client.query(
    `insert into loyalty_programs (establishment_id, kind, stamps_required, points_per_riyal, reward, active) values ($1, $2, $3, $4, $5, true)
     on conflict (establishment_id) do update set kind = excluded.kind, stamps_required = excluded.stamps_required,
       points_per_riyal = excluded.points_per_riyal, reward = excluded.reward, active = true, updated_at = now()`,
    [establishmentId, shop.loyalty.kind, shop.loyalty.required, shop.loyalty.pointsPerRiyal, shop.loyalty.reward],
  );
}

const CODE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const cardCode = () => Array.from({ length: 8 }, () => CODE[randomInt(CODE.length)]).join("");

async function writeOrders(client: PoolClient, establishmentId: string, shop: DemoShop): Promise<void> {
  const { rows: clock } = await client.query<{ hour: number; minute: number }>(
    "select extract(hour from now() at time zone 'Asia/Riyadh')::int as hour, extract(minute from now() at time zone 'Asia/Riyadh')::int as minute",
  );
  const cards = Array.from({ length: DEMO_CARDS }, (_unused, i) => ({ id: demoId(shop.slug, `card:${i}`), token: randomBytes(16).toString("base64url"), code: cardCode() }));
  await client.query(
    `insert into loyalty_cards (id, establishment_id, token, code, created_at)
     select c.id, $1, c.token, c.code, now() - interval '35 days' from jsonb_to_recordset($2::jsonb) as c(id uuid, token text, code text)`,
    [establishmentId, JSON.stringify(cards)],
  );

  const all: DemoOrder[] = [...pastOrders(shop, clock[0].hour, clock[0].minute), ...liveOrders(shop)].sort((a, b) => b.ago - a.ago);
  const orders = all.map((o, i) => ({
    n: i,
    id: demoId(shop.slug, `order:${i}`),
    branch_id: demoId(shop.slug, `branch:${o.branch}`),
    token: randomBytes(16).toString("base64url"),
    status: o.status,
    via: o.online ? "online" : "dashboard",
    type: o.type,
    table_id: o.table && demoId(shop.slug, `table:${o.branch}:${o.table}`),
    table_label: o.table,
    car: o.car,
    customer: o.customer,
    note: o.note,
    total: o.total,
    ago: o.ago,
    prep: o.prep,
    pickup: o.pickup,
    paid: o.paid,
  }));
  // Numbers run A1, A2, ... inside each branch and business day, in the order the orders came.
  await client.query(
    `insert into tickets (id, establishment_id, branch_id, business_date, number, customer_name, note, public_token, status, created_via, created_at,
                          accepted_at, ready_at, handed_over_at, cancelled_at, order_type, table_id, table_label, car_details, subtotal, total, paid_at, paid_method)
     select t.id, $1, t.branch_id, t.day, 'A' || row_number() over (partition by t.branch_id, t.day order by t.n), t.customer, t.note, t.token, t.status::ticket_status, t.via, t.at,
            case when t.status <> 'placed' then t.at end,
            case when t.status in ('ready', 'handed_over') then least(t.at + t.prep * interval '1 minute', now()) end,
            case when t.status = 'handed_over' then t.at + (t.prep + t.pickup) * interval '1 minute' end,
            case when t.status = 'cancelled' then t.at + interval '2 minutes' end,
            t.type, t.table_id, t.table_label, t.car, t.total, t.total,
            case when t.paid is not null then t.at + (t.prep + t.pickup) * interval '1 minute' end, t.paid
     from (
       select o.*, now() - o.ago * interval '1 minute' as at,
              (((now() - o.ago * interval '1 minute') at time zone b.timezone) - (b.business_day_starts_at - time '00:00'))::date as day
       from jsonb_to_recordset($2::jsonb) as o(n integer, id uuid, branch_id uuid, token text, status text, via text, type text, table_id uuid, table_label text,
                                               car text, customer text, note text, total numeric, ago float8, prep float8, pickup float8, paid text)
       join branches b on b.id = o.branch_id
     ) t`,
    [establishmentId, JSON.stringify(orders)],
  );
  await client.query(
    `insert into order_counters (establishment_id, branch_id, business_date, last_number)
     select establishment_id, branch_id, business_date, count(*) from tickets where establishment_id = $1 group by 1, 2, 3`,
    [establishmentId],
  );
  const lines = all.flatMap((o, i) =>
    o.lines.map((l, position) => ({ ticket_id: orders[i].id, item_id: demoId(shop.slug, `item:${l.item}`), position, name_ar: l.ar, name_en: l.en, options: l.options, unit_price: l.price, quantity: l.quantity })),
  );
  await client.query(
    `insert into ticket_items (establishment_id, ticket_id, item_id, position, name_ar, name_en, options, unit_price, quantity)
     select $1, l.ticket_id, l.item_id, l.position, l.name_ar, l.name_en, l.options, l.unit_price, l.quantity
     from jsonb_to_recordset($2::jsonb) as l(ticket_id uuid, item_id uuid, position smallint, name_ar text, name_en text, options jsonb, unit_price numeric, quantity smallint)`,
    [establishmentId, JSON.stringify(lines)],
  );
  const rated = all.flatMap((o, i) => (o.rating ? [{ ticket_id: orders[i].id, ...o.rating }] : []));
  await client.query(
    `insert into ratings (establishment_id, ticket_id, stars, comment, created_at)
     select $1, r.ticket_id, r.stars, r.comment, t.handed_over_at + interval '4 minutes'
     from jsonb_to_recordset($2::jsonb) as r(ticket_id uuid, stars smallint, comment text) join tickets t on t.id = r.ticket_id`,
    [establishmentId, JSON.stringify(rated)],
  );
  const stamped = all.flatMap((o, i) => (o.card === null ? [] : [{ ticket_id: orders[i].id, card_id: cards[o.card].id }]));
  await client.query(
    `insert into loyalty_stamps (establishment_id, card_id, ticket_id, kind, units, created_at)
     select $1, s.card_id, s.ticket_id, $3, case when $3 = 'points' then floor(t.total * $4::numeric)::int else 1 end, t.created_at
     from jsonb_to_recordset($2::jsonb) as s(ticket_id uuid, card_id uuid) join tickets t on t.id = s.ticket_id`,
    [establishmentId, JSON.stringify(stamped), shop.loyalty.kind, shop.loyalty.pointsPerRiyal],
  );
  await client.query(
    `insert into service_calls (establishment_id, branch_id, table_id, kind, created_at) values ($1, $2, $3, 'bill', now() - interval '1 minute')`,
    [establishmentId, demoId(shop.slug, "branch:main"), demoId(shop.slug, `table:main:${shop.branches[0].tables[3]}`)],
  );
}

/** Puts a demo shop back to its start: menu, settings, tables, screens, a month of orders, and orders being prepared now. */
export async function resetDemo(pool: Pool, key: DemoKey, options: { onlyIfStale?: boolean; minGapSeconds?: number } = {}): Promise<boolean> {
  const shop = DEMO_SHOPS[key];
  const establishmentId = demoId(shop.slug, "shop");
  const users = await demoUsers(pool, shop);
  await createShop(pool, shop, users);
  const done = await withDbContext(pool, { establishmentId }, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended('demo:' || $1, 0))", [establishmentId]);
    // Somebody may be showing the shop right now: it is stale only when nothing has happened in it for a while.
    const { rows } = await client.query<{ stale: boolean; just_reset: boolean }>(
      `select coalesce(e.demo_reset_at > now() - make_interval(secs => $3), false) as just_reset, e.demo_reset_at is null or (
                e.demo_reset_at < now() - make_interval(mins => $2)
                and not exists (select 1 from tickets t where greatest(t.created_at, t.accepted_at, t.ready_at, t.handed_over_at, t.cancelled_at) > greatest(e.demo_reset_at, now() - make_interval(mins => $2)))
              ) as stale
       from establishments e where e.id = $1 and e.is_demo`,
      [establishmentId, STALE_MINUTES, options.minGapSeconds ?? 0],
    );
    if (!rows[0]) throw new Error("the demo shop's id belongs to a shop that is not a demo");
    if ((options.onlyIfStale && !rows[0].stale) || rows[0].just_reset) return false;
    await client.query("select reset_demo_activity($1)", [establishmentId]);
    await writeSettings(client, establishmentId, shop);
    await writeMembers(client, establishmentId, shop, users);
    await writeMenu(client, establishmentId, shop);
    await writeOrders(client, establishmentId, shop);
    return true;
  });
  if (done) await restoreDemoPhotos(pool, key, (item) => demoId(shop.slug, `item:${item}`), establishmentId);
  return done;
}

/** The user behind a demo role, for a one-press entry. Null unless the shop is a demo. */
export async function demoUser(pool: Pool, key: DemoKey, role: DemoRole): Promise<{ userId: string; establishmentId: string } | null> {
  const establishmentId = demoId(DEMO_SHOPS[key].slug, "shop");
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ user_id: string }>(
      `select m.user_id from memberships m join establishments e on e.id = m.establishment_id
       where e.id = $1 and e.is_demo and m.role = $2::member_role limit 1`,
      [establishmentId, role],
    );
    return rows[0] ? { userId: rows[0].user_id, establishmentId } : null;
  });
}

/** Links of a demo shop for the page that shows it. */
export function demoLinks(key: DemoKey) {
  const { slug, branches } = DEMO_SHOPS[key];
  return {
    menu: `/m/${slug}`,
    table: `/m/${slug}?t=${demoTableCode(slug, "main", branches[0].tables[4])}`,
    tableLabel: branches[0].tables[4],
    kitchen: `/s/${demoScreenToken(slug, "kitchen")}`,
    waiting: `/s/${demoScreenToken(slug, "waiting")}`,
    counter: `/s/${demoScreenToken(slug, "counter")}`,
  };
}

/**
 * For the hourly job: every demo shop goes back to its start at four in the
 * morning in Riyadh, used or not, so nothing a visitor wrote stays for a day.
 * One that missed its night is done at the next hour. Never creates a shop.
 */
export async function resetDemosDaily(pool: Pool): Promise<number> {
  let done = 0;
  for (const key of Object.keys(DEMO_SHOPS) as DemoKey[]) {
    const { rows } = await withDbContext(pool, { establishmentId: demoId(DEMO_SHOPS[key].slug, "shop") }, (client) =>
      client.query(
        `select 1 from establishments where is_demo and (demo_reset_at < now() - interval '26 hours'
           or (extract(hour from now() at time zone 'Asia/Riyadh') = 4 and demo_reset_at < now() - interval '1 hour'))`,
      ),
    );
    if (rows.length > 0 && (await resetDemo(pool, key))) done++;
  }
  return done;
}

/** Counts a visitor's entry into a demo shop; false when it is one too many. */
export async function mayEnterDemo(pool: Pool, key: DemoKey, visitor: (establishmentId: string) => Buffer): Promise<boolean> {
  const establishmentId = demoId(DEMO_SHOPS[key].slug, "shop");
  return withDbContext(pool, { establishmentId }, async (client) => !(await overPublicLimit(client, establishmentId, "demo", visitor(establishmentId))));
}
