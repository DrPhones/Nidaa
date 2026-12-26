import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { BusinessKind, OrderType } from "@/lib/business-kind";
import type { Lang } from "@/lib/i18n";
import { afterCommit, enterTenant, isPgError, withDbContext } from "./db/tenant";
import { wakeBackgroundWork } from "./platform";
import { enqueueTicketEvent } from "./webhooks";
import { isPushServiceEndpoint } from "./web-pusher";

/** First ring when the order is ready, then again if the customer has not looked. */
export const RING_SCHEDULE_MINUTES = [0, 1, 2, 4];
export const MAX_SUBSCRIPTIONS_PER_TICKET = 5;

/** "placed" is an online order the shop has not accepted yet; every other ticket starts at "waiting". */
export type TicketStatus = "placed" | "waiting" | "ready" | "seen" | "handed_over" | "cancelled";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const ticketInputSchema = z.object({
  branchId: z.uuid(),
  number: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,10}$/, "رقم الطلب من 1 إلى 10 أحرف إنجليزية أو أرقام أو شرطة"),
  customerName: optionalText(60),
  note: optionalText(200),
  externalRef: optionalText(100),
  /** The order's total in riyals, when the shop wants it on the ticket (points and sales reports use it). */
  total: z
    .string()
    .trim()
    .regex(/^\d{1,6}(\.\d{1,2})?$/, "المبلغ رقم، مثل 25 أو 25.50")
    .nullish()
    .or(z.literal("").transform(() => null))
    .transform((v) => v ?? null),
});
export type TicketInput = z.infer<typeof ticketInputSchema>;
export type NewTicket = Omit<TicketInput, "total"> & { total?: string | null };

export type Ticket = {
  id: string;
  branchId: string;
  number: string;
  customerName: string | null;
  note: string | null;
  externalRef: string | null;
  publicToken: string;
  status: TicketStatus;
  createdAt: Date;
  readyAt: Date | null;
  seenAt: Date | null;
  handedOverAt: Date | null;
  cancelledAt: Date | null;
  /** The customer tapped "on my way" after the ready ring. */
  comingAt: Date | null;
  /** Created with a test API key: never rings a phone and never shows on screens. */
  isTest: boolean;
  /** Placed by the customer from the menu page. */
  online: boolean;
  orderType: OrderType;
  tableLabel: string | null;
  carDetails: string | null;
  /** NUMERIC text in riyals; null for a ticket that is only a number. */
  subtotal: string | null;
  discount: string;
  total: string | null;
  promoCode: string | null;
  acceptedAt: Date | null;
  wantedAt: Date | null;
  /** The customer said they reached the branch (car orders). */
  arrivedAt: Date | null;
  paidMethod: PaidMethod | null;
  cancelReason: string | null;
  ringSentAt: Date | null;
  ringFailedAt: Date | null;
};
export type PaidMethod = "cash" | "card" | "online";

/** One line of an order, with the names and price of the moment it was placed. */
export type OrderLine = { nameAr: string; nameEn: string | null; options: { ar: string; en: string | null }[]; unitPrice: string; quantity: number };

/** Limits a ticket operation to one branch and/or to test or live tickets. */
export type TicketScope = { branchId?: string; isTest?: boolean };

export type TicketRow = {
  id: string;
  branch_id: string;
  number: string;
  customer_name: string | null;
  note: string | null;
  external_ref: string | null;
  public_token: string;
  status: TicketStatus;
  created_at: Date;
  ready_at: Date | null;
  seen_at: Date | null;
  handed_over_at: Date | null;
  cancelled_at: Date | null;
  coming_at: Date | null;
  is_test: boolean;
  created_via: string;
  order_type: OrderType;
  table_label: string | null;
  car_details: string | null;
  subtotal: string | null;
  discount: string;
  total: string | null;
  promo_code: string | null;
  accepted_at: Date | null;
  wanted_at: Date | null;
  arrived_at: Date | null;
  paid_method: PaidMethod | null;
  cancel_reason: string | null;
  ring_sent_at: Date | null;
  ring_failed_at: Date | null;
};

export const TICKET_COLUMNS =
  "t.id, t.branch_id, t.number, t.customer_name, t.note, t.external_ref, t.public_token, t.status, t.created_at, t.ready_at, " +
  "t.seen_at, t.handed_over_at, t.cancelled_at, t.coming_at, t.is_test, t.created_via, t.order_type, t.table_label, t.car_details, " +
  "t.subtotal, t.discount, t.total, t.promo_code, t.accepted_at, t.wanted_at, t.arrived_at, t.paid_method, t.cancel_reason, " +
  "t.ring_sent_at, t.ring_failed_at";

/** SQL condition for a TicketScope passed as $2 (branch id) and $3 (is_test). */
export const SCOPE_SQL = "($2::uuid is null or t.branch_id = $2) and ($3::boolean is null or t.is_test = $3)";
export const scopeParams = (scope: TicketScope = {}) => [scope.branchId ?? null, scope.isTest ?? null];

export function toTicket(r: TicketRow): Ticket {
  return {
    id: r.id,
    branchId: r.branch_id,
    number: r.number,
    customerName: r.customer_name,
    note: r.note,
    externalRef: r.external_ref,
    publicToken: r.public_token,
    status: r.status,
    createdAt: r.created_at,
    readyAt: r.ready_at,
    seenAt: r.seen_at,
    handedOverAt: r.handed_over_at,
    cancelledAt: r.cancelled_at,
    comingAt: r.coming_at,
    isTest: r.is_test,
    online: r.created_via === "online",
    orderType: r.order_type,
    tableLabel: r.table_label,
    carDetails: r.car_details,
    subtotal: r.subtotal,
    discount: r.discount,
    total: r.total,
    promoCode: r.promo_code,
    acceptedAt: r.accepted_at,
    wantedAt: r.wanted_at,
    arrivedAt: r.arrived_at,
    paidMethod: r.paid_method,
    cancelReason: r.cancel_reason,
    ringSentAt: r.ring_sent_at,
    ringFailedAt: r.ring_failed_at,
  };
}

/** The branch's current business day: the local date, rolled back before the day-start hour. */
export const BUSINESS_DATE = `((now() at time zone b.timezone) - (b.business_day_starts_at - time '00:00'))::date`;

export type CreateTicketResult =
  | { ok: true; ticket: Ticket }
  | { ok: false; reason: "number_taken" | "branch_not_found" };

/**
 * Inserts a ticket inside the caller's transaction. A duplicate number raises
 * unique_violation (23505), which aborts the transaction: callers map it to
 * "number_taken" after the rollback.
 */
export async function insertTicket(
  client: PoolClient,
  establishmentId: string,
  input: NewTicket,
  via: "dashboard" | "api" | "screen",
  isTest = false,
): Promise<CreateTicketResult> {
  const { rows } = await client.query<TicketRow>(
    `insert into tickets as t
       (establishment_id, branch_id, business_date, number, customer_name, note, external_ref, public_token, created_via, is_test, subtotal, total)
     select $1, b.id, ${BUSINESS_DATE}, $3, $4, $5, $6, $7, $8, $9, $10::numeric, $10::numeric from branches b where b.id = $2 and b.closed_at is null
     returning ${TICKET_COLUMNS}`,
    [
      establishmentId,
      input.branchId,
      input.number,
      input.customerName,
      input.note,
      input.externalRef,
      randomBytes(16).toString("base64url"),
      via,
      isTest,
      input.total ?? null,
    ],
  );
  // No row: the branch does not exist in this establishment (RLS hides others).
  if (!rows[0]) return { ok: false, reason: "branch_not_found" };
  return { ok: true, ticket: toTicket(rows[0]) };
}

export async function createTicket(
  pool: Pool,
  establishmentId: string,
  input: NewTicket,
  via: "dashboard" | "api" | "screen",
): Promise<CreateTicketResult> {
  try {
    return await withDbContext(pool, { establishmentId }, (client) => insertTicket(client, establishmentId, input, via));
  } catch (error) {
    if (isPgError(error, "23505")) return { ok: false, reason: "number_taken" };
    throw error;
  }
}

export async function getTicket(
  pool: Pool,
  establishmentId: string,
  ticketId: string,
  scope?: TicketScope,
): Promise<Ticket | null> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<TicketRow>(`select ${TICKET_COLUMNS} from tickets t where t.id = $1 and ${SCOPE_SQL}`, [
      ticketId,
      ...scopeParams(scope),
    ]);
    return rows[0] ? toTicket(rows[0]) : null;
  });
}

export async function findTicketByExternalRef(
  pool: Pool,
  establishmentId: string,
  externalRef: string,
): Promise<Ticket | null> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<TicketRow>(
      `select ${TICKET_COLUMNS} from tickets t where t.external_ref = $1 order by t.created_at desc limit 1`,
      [externalRef],
    );
    return rows[0] ? toTicket(rows[0]) : null;
  });
}

/** What was ordered on each of `ticketIds`, in the order the customer sees it. One query for all of them. */
export async function orderLines(client: PoolClient, ticketIds: string[]): Promise<Map<string, OrderLine[]>> {
  const lines = new Map<string, OrderLine[]>();
  if (ticketIds.length === 0) return lines;
  const { rows } = await client.query<{
    ticket_id: string;
    name_ar: string;
    name_en: string | null;
    options: { ar: string; en: string | null }[];
    unit_price: string;
    quantity: number;
  }>(
    "select ticket_id, name_ar, name_en, options, unit_price, quantity from ticket_items where ticket_id = any($1::uuid[]) order by ticket_id, position",
    [ticketIds],
  );
  for (const r of rows) {
    const list = lines.get(r.ticket_id) ?? [];
    list.push({ nameAr: r.name_ar, nameEn: r.name_en, options: r.options, unitPrice: r.unit_price, quantity: r.quantity });
    lines.set(r.ticket_id, list);
  }
  return lines;
}

/** A ticket on the cashier's board: with what was ordered and whether any phone will ring for it. */
export type BoardTicket = Ticket & { lines: OrderLine[]; phones: number };

/** Today's tickets for one branch: new online orders first, then active, then closed. */
export async function listTodayTickets(pool: Pool, establishmentId: string, branchId: string): Promise<BoardTicket[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<TicketRow & { phones: number }>(
      `select ${TICKET_COLUMNS}, (select count(*)::int from push_subscriptions p where p.ticket_id = t.id) as phones
       from tickets t join branches b on b.id = t.branch_id
       where t.branch_id = $1 and (
         t.business_date = ${BUSINESS_DATE}
         -- Still open when the business day turned: it must not vanish from the board.
         or (t.status in ('placed', 'waiting', 'ready', 'seen') and t.created_at > now() - interval '12 hours'))
       order by case t.status when 'placed' then 0 when 'waiting' then 1 when 'ready' then 2 when 'seen' then 3 else 4 end,
                case when t.status = 'placed' then t.created_at end, t.created_at desc
       limit 500`,
      [branchId],
    );
    const lines = await orderLines(client, rows.map((r) => r.id));
    return rows.map((r) => ({ ...toTicket(r), phones: r.phones, lines: lines.get(r.id) ?? [] }));
  });
}

export type TransitionResult =
  | { ok: true; changed: boolean; ticket: Ticket }
  | { ok: false; reason: "not_found" | "invalid_state" };

/**
 * Marks a ticket ready and queues the ring plus the re-rings, in one
 * transaction. Calling it again for a ticket that is already ready does
 * nothing (no second set of notifications).
 */
export async function readyInTransaction(
  client: PoolClient,
  establishmentId: string,
  ticketId: string,
  scope?: TicketScope,
): Promise<TransitionResult> {
  const updated = await client.query<TicketRow>(
    `update tickets t set status = 'ready', ready_at = now()
     where t.id = $1 and t.status = 'waiting' and ${SCOPE_SQL}
     returning ${TICKET_COLUMNS}`,
    [ticketId, ...scopeParams(scope)],
  );
  if (updated.rows[0]) {
    // A test ticket never rings a phone: no push jobs are queued for it.
    if (!updated.rows[0].is_test) {
      await client.query(
        `insert into jobs (establishment_id, kind, ticket_id, run_at)
         select $1, 'ticket_ready_push', $2, now() + make_interval(mins => m) from unnest($3::int[]) as m`,
        [establishmentId, ticketId, RING_SCHEDULE_MINUTES],
      );
      // The first ring is due now: start it as soon as this transaction commits.
      afterCommit(client, wakeBackgroundWork);
    }
    await enqueueTicketEvent(client, ticketId, "ticket.ready");
    return { ok: true, changed: true, ticket: toTicket(updated.rows[0]) };
  }
  const current = await client.query<TicketRow>(
    `select ${TICKET_COLUMNS} from tickets t where t.id = $1 and ${SCOPE_SQL}`,
    [ticketId, ...scopeParams(scope)],
  );
  const row = current.rows[0];
  if (!row) return { ok: false, reason: "not_found" };
  // Cancelled, or an online order nobody accepted yet: neither can be ready.
  if (row.status === "cancelled" || row.status === "placed") return { ok: false, reason: "invalid_state" };
  return { ok: true, changed: false, ticket: toTicket(row) };
}

export function markReady(pool: Pool, establishmentId: string, ticketId: string, scope?: TicketScope) {
  return withDbContext(pool, { establishmentId }, (client) => readyInTransaction(client, establishmentId, ticketId, scope));
}

/**
 * Marks today's ticket with this order number ready, for a POS that only knows
 * its own order number. Cancelled tickets are skipped, so a number reused after
 * a cancellation finds the live ticket.
 */
export async function markReadyByNumber(
  pool: Pool,
  establishmentId: string,
  branchId: string,
  number: string,
  isTest: boolean,
): Promise<TransitionResult> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `select t.id from tickets t join branches b on b.id = t.branch_id
       where t.branch_id = $1 and t.business_date = ${BUSINESS_DATE} and t.number = $2
         and t.is_test = $3 and t.status <> 'cancelled'`,
      [branchId, number, isTest],
    );
    if (!rows[0]) return { ok: false, reason: "not_found" };
    return readyInTransaction(client, establishmentId, rows[0].id, { branchId, isTest });
  });
}

async function moveTo(
  pool: Pool,
  establishmentId: string,
  ticketId: string,
  target: "handed_over" | "cancelled",
  scope?: TicketScope,
  reason: string | null = null,
): Promise<TransitionResult> {
  const stamp = target === "handed_over" ? "handed_over_at" : "cancelled_at";
  try {
    return await withDbContext(pool, { establishmentId }, async (client) => {
      const current = await client.query<TicketRow>(
        `select ${TICKET_COLUMNS} from tickets t where t.id = $1 and ${SCOPE_SQL} for update`,
        [ticketId, ...scopeParams(scope)],
      );
      const row = current.rows[0];
      if (!row) return { ok: false, reason: "not_found" } as const;
      if (row.status === target) return { ok: true, changed: false, ticket: toTicket(row) } as const;
      const updated = await client.query<TicketRow>(
        `update tickets t set status = $2, ${stamp} = now(), cancel_reason = $3 where t.id = $1 returning ${TICKET_COLUMNS}`,
        [ticketId, target, target === "cancelled" ? reason : null],
      );
      if (target === "cancelled") await releasePromo(client, row.promo_code);
      await enqueueTicketEvent(client, ticketId, target === "handed_over" ? "ticket.handed_over" : "ticket.cancelled");
      return { ok: true, changed: true, ticket: toTicket(updated.rows[0]) } as const;
    });
  } catch (error) {
    // The database trigger refuses backward moves (e.g. cancelled -> handed over).
    if (isPgError(error, "23514")) return { ok: false, reason: "invalid_state" };
    throw error;
  }
}

export const markHandedOver = (pool: Pool, establishmentId: string, ticketId: string, scope?: TicketScope) =>
  moveTo(pool, establishmentId, ticketId, "handed_over", scope);
/** `reason` is shown to the customer, e.g. why the shop could not take the order. */
export const cancelTicket = (pool: Pool, establishmentId: string, ticketId: string, scope?: TicketScope, reason: string | null = null) =>
  moveTo(pool, establishmentId, ticketId, "cancelled", scope, reason);

/** A cancelled order gives its promo code use back. */
export async function releasePromo(client: PoolClient, code: string | null): Promise<void> {
  if (code) await client.query("update promo_codes set uses = greatest(uses - 1, 0) where code = $1", [code]);
}

// ---- Customer side: everything is reached through the unguessable token. ----

export type CustomerTicket = {
  number: string;
  status: TicketStatus;
  establishmentName: string;
  establishmentSlug: string;
  branchName: string;
  /** The branch's Google Maps link, when its owner added one. */
  branchMapsUrl: string | null;
  /** Collected recently and not rated yet: the page asks for a rating. */
  canRate: boolean;
  rated: boolean;
  /** Offered to every customer once they have rated, whatever the stars. */
  googleReviewUrl: string | null;
  /** The establishment's active stamp card, if any. */
  loyalty: { kind: "stamps" | "points"; stampsRequired: number; reward: string } | null;
  coming: boolean;
  online: boolean;
  orderType: OrderType;
  tableLabel: string | null;
  arrived: boolean;
  /** When the shop expects it to be ready, from the branch's usual preparation time. */
  expectedAt: Date | null;
  lines: OrderLine[];
  subtotal: string | null;
  discount: string;
  total: string | null;
  paid: boolean;
  cancelReason: string | null;
  /** The language the order was placed in. */
  lang: Lang;
};

/** How long after collecting the order a customer can still rate it. */
export const RATING_WINDOW_DAYS = 3;

/** Runs `work` for the ticket behind `token`, or returns null for an unknown token. */
export async function withTicketToken<T>(
  pool: Pool,
  token: string,
  work: (client: PoolClient, ticket: { id: string; establishmentId: string }) => Promise<T>,
): Promise<T | null> {
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) return null;
  return withDbContext(pool, { lookup: { ticketToken: token } }, async (client) => {
    const { rows } = await client.query<{ id: string; establishment_id: string }>(
      "select id, establishment_id from tickets where public_token = $1",
      [token],
    );
    const found = rows[0];
    if (!found) return null;
    await enterTenant(client, found.establishment_id);
    return work(client, { id: found.id, establishmentId: found.establishment_id });
  });
}

export function getCustomerTicket(pool: Pool, token: string): Promise<CustomerTicket | null> {
  return withTicketToken(pool, token, async (client, ticket) => {
    // Its holder has the order now, so the counter screen stops showing its QR code.
    await client.query("update tickets set opened_at = now() where id = $1 and opened_at is null", [ticket.id]);
    const { rows } = await client.query<{
      number: string;
      status: TicketStatus;
      e_name: string;
      e_slug: string;
      b_name: string;
      b_maps_url: string | null;
      rated: boolean;
      in_window: boolean;
      google_review_url: string | null;
      stamps_required: number | null;
      reward: string | null;
      loyalty_kind: "stamps" | "points" | null;
      coming: boolean;
      online: boolean;
      order_type: OrderType;
      table_label: string | null;
      arrived: boolean;
      expected_at: Date | null;
      subtotal: string | null;
      discount: string;
      total: string | null;
      paid: boolean;
      cancel_reason: string | null;
      lang: Lang;
    }>(
      `select t.number, t.status, t.created_via = 'online' as online, t.order_type, t.table_label, t.arrived_at is not null as arrived,
              coalesce(t.wanted_at, t.accepted_at + make_interval(mins => b.prep_minutes)) as expected_at,
              t.subtotal, t.discount, t.total, t.paid_at is not null as paid, t.cancel_reason, t.lang,
              lp.kind as loyalty_kind, e.name as e_name, e.slug as e_slug, b.name as b_name, b.maps_url as b_maps_url,
              exists (select 1 from ratings r where r.ticket_id = t.id) as rated,
              coalesce(t.handed_over_at > now() - make_interval(days => $2), false) as in_window,
              e.google_review_url, lp.stamps_required, lp.reward, t.coming_at is not null as coming
       from tickets t join establishments e on e.id = t.establishment_id join branches b on b.id = t.branch_id
       left join loyalty_programs lp on lp.establishment_id = t.establishment_id and lp.active and not t.is_test
       where t.id = $1`,
      [ticket.id, RATING_WINDOW_DAYS],
    );
    const r = rows[0];
    const lines = await orderLines(client, [ticket.id]);
    return {
      online: r.online,
      orderType: r.order_type,
      tableLabel: r.table_label,
      arrived: r.arrived,
      expectedAt: r.expected_at,
      lines: lines.get(ticket.id) ?? [],
      subtotal: r.subtotal,
      discount: r.discount,
      total: r.total,
      paid: r.paid,
      cancelReason: r.cancel_reason,
      lang: r.lang,
      number: r.number,
      status: r.status,
      establishmentName: r.e_name,
      establishmentSlug: r.e_slug,
      branchName: r.b_name,
      branchMapsUrl: r.b_maps_url,
      canRate: r.status === "handed_over" && r.in_window && !r.rated,
      rated: r.rated,
      googleReviewUrl: r.rated ? r.google_review_url : null,
      loyalty: r.stamps_required && r.reward && r.loyalty_kind ? { kind: r.loyalty_kind, stampsRequired: r.stamps_required, reward: r.reward } : null,
      coming: r.coming,
    };
  });
}

/** The customer opened the page after the ring: stop re-ringing. */
export async function markSeenByCustomer(pool: Pool, token: string): Promise<boolean> {
  const result = await withTicketToken(pool, token, async (client, ticket) => {
    const res = await client.query("update tickets set status = 'seen', seen_at = now() where id = $1 and status = 'ready'", [
      ticket.id,
    ]);
    if (res.rowCount !== 1) return false;
    await enqueueTicketEvent(client, ticket.id, "ticket.seen");
    return true;
  });
  return result ?? false;
}

/**
 * The customer taps "on my way" once the order is ready. That also counts as
 * having seen the ring, so re-rings stop. Returns false when the order is not
 * ready (or no longer open).
 */
export async function markComing(pool: Pool, token: string): Promise<boolean> {
  const result = await withTicketToken(pool, token, async (client, ticket) => {
    const seen = await client.query("update tickets set status = 'seen', seen_at = now() where id = $1 and status = 'ready'", [
      ticket.id,
    ]);
    if (seen.rowCount === 1) await enqueueTicketEvent(client, ticket.id, "ticket.seen");
    const res = await client.query(
      "update tickets set coming_at = coalesce(coming_at, now()) where id = $1 and status = 'seen'",
      [ticket.id],
    );
    return res.rowCount === 1;
  });
  return result ?? false;
}

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().max(1000).refine(isPushServiceEndpoint, "not a browser push service"),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{20,200}={0,2}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{8,100}={0,2}$/),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export type SubscribeResult = { ok: true } | { ok: false; reason: "not_found" | "closed" | "too_many" };

export async function addPushSubscription(
  pool: Pool,
  token: string,
  subscription: PushSubscriptionInput,
): Promise<SubscribeResult> {
  const result = await withTicketToken(pool, token, async (client, ticket): Promise<SubscribeResult> => {
    const { rows } = await client.query<{ status: TicketStatus; subs: number }>(
      `select t.status, (select count(*)::int from push_subscriptions p where p.ticket_id = t.id) as subs
       from tickets t where t.id = $1 for update`,
      [ticket.id],
    );
    if (!["placed", "waiting", "ready"].includes(rows[0].status)) return { ok: false, reason: "closed" };
    if (rows[0].subs >= MAX_SUBSCRIPTIONS_PER_TICKET) return { ok: false, reason: "too_many" };
    await client.query(
      `insert into push_subscriptions (establishment_id, ticket_id, endpoint, p256dh, auth)
       values ($1, $2, $3, $4, $5) on conflict (ticket_id, endpoint) do nothing`,
      [ticket.establishmentId, ticket.id, subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth],
    );
    return { ok: true };
  });
  return result ?? { ok: false, reason: "not_found" };
}

// ---- Display screens ----

export type ScreenKind = "kitchen" | "waiting" | "counter";
export type Screen = { id: string; branchId: string; kind: ScreenKind; name: string; createdAt: Date };

const hashToken = (token: string) => createHash("sha256").update(token).digest();

export async function createScreen(
  pool: Pool,
  establishmentId: string,
  input: { branchId: string; kind: ScreenKind; name: string },
): Promise<{ ok: true; id: string; token: string } | { ok: false; reason: "branch_not_found" }> {
  const token = randomBytes(24).toString("base64url");
  try {
    const { rows } = await withDbContext(pool, { establishmentId }, (client) =>
      client.query<{ id: string }>(
        "insert into screens (establishment_id, branch_id, kind, name, token_hash) values ($1, $2, $3, $4, $5) returning id",
        [establishmentId, input.branchId, input.kind, input.name, hashToken(token)],
      ),
    );
    return { ok: true, id: rows[0].id, token };
  } catch (error) {
    if (isPgError(error, "23503")) return { ok: false, reason: "branch_not_found" };
    throw error;
  }
}

export async function listScreens(pool: Pool, establishmentId: string): Promise<Screen[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ id: string; branch_id: string; kind: ScreenKind; name: string; created_at: Date }>(
      "select id, branch_id, kind, name, created_at from screens where revoked_at is null order by created_at",
    );
    return rows.map((r) => ({ id: r.id, branchId: r.branch_id, kind: r.kind, name: r.name, createdAt: r.created_at }));
  });
}

export async function revokeScreen(pool: Pool, establishmentId: string, screenId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query("update screens set revoked_at = now() where id = $1 and revoked_at is null", [screenId]);
    return res.rowCount === 1;
  });
}

export type ScreenTicket = {
  id: string;
  number: string;
  status: TicketStatus;
  customerName: string | null;
  note: string | null;
  orderType: OrderType;
  tableLabel: string | null;
  carDetails: string | null;
  arrived: boolean;
  /** Milliseconds since the epoch: when preparation could start, and when the customer wants it. */
  since: number;
  wantedAt: number | null;
  lines: OrderLine[];
};

export type ScreenView = {
  kind: ScreenKind;
  name: string;
  establishmentName: string;
  branchName: string;
  /** The shop's colour and logo, so the screen on the wall looks like the shop. */
  brandColor: string | null;
  logo: { slug: string; version: number } | null;
  businessKind: BusinessKind;
  /** The branch's usual preparation time: a kitchen screen colours an order that takes longer. */
  prepMinutes: number | null;
  tickets: ScreenTicket[];
  /** Counter screen only: the order just created, for the customer to scan. */
  counter: { number: string; publicToken: string } | null;
};

/** How long the counter screen keeps showing a new order's QR code. */
export const COUNTER_SHOW_MINUTES = 3;

async function withScreen<T>(
  pool: Pool,
  token: string,
  work: (client: PoolClient, screen: { id: string; establishmentId: string; branchId: string; kind: ScreenKind }) => Promise<T>,
): Promise<T | null> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  return withDbContext(pool, { lookup: { screenTokenHash: hashToken(token) } }, async (client) => {
    const { rows } = await client.query<{ id: string; establishment_id: string; branch_id: string; kind: ScreenKind }>(
      "select id, establishment_id, branch_id, kind from screens where token_hash = $1 and revoked_at is null",
      [hashToken(token)],
    );
    const screen = rows[0];
    if (!screen) return null;
    await enterTenant(client, screen.establishment_id);
    return work(client, { id: screen.id, establishmentId: screen.establishment_id, branchId: screen.branch_id, kind: screen.kind });
  });
}

/** What a screen shows. The waiting-area screen never shows names or notes. */
export function getScreenView(pool: Pool, token: string): Promise<ScreenView | null> {
  return withScreen(pool, token, async (client, screen) => {
    const meta = await client.query<{
      s_name: string;
      e_name: string;
      b_name: string;
      slug: string;
      brand_color: string | null;
      business_kind: BusinessKind;
      prep_minutes: number | null;
      logo_version: string | null;
    }>(
      `select s.name as s_name, e.name as e_name, b.name as b_name, e.slug, e.brand_color, e.business_kind, b.prep_minutes,
              (select (extract(epoch from l.updated_at) * 1000)::bigint::text from establishment_logos l where l.establishment_id = e.id) as logo_version
       from screens s join establishments e on e.id = s.establishment_id join branches b on b.id = s.branch_id
       where s.id = $1`,
      [screen.id],
    );
    const m = meta.rows[0];
    const base = {
      kind: screen.kind,
      name: m.s_name,
      establishmentName: m.e_name,
      branchName: m.b_name,
      brandColor: m.brand_color,
      logo: m.logo_version ? { slug: m.slug, version: Number(m.logo_version) } : null,
      businessKind: m.business_kind,
      prepMinutes: m.prep_minutes,
    };
    if (screen.kind === "counter") {
      // The counter screen shows only the newest open order not yet opened by its
      // customer, never a list or names.
      const latest = await client.query<{ number: string; public_token: string }>(
        `select t.number, t.public_token from tickets t
         where t.branch_id = $1 and t.status = 'waiting' and not t.is_test and t.opened_at is null and t.created_via <> 'online'
           and t.created_at > now() - make_interval(mins => $2)
         order by t.created_at desc limit 1`,
        [screen.branchId, COUNTER_SHOW_MINUTES],
      );
      const r = latest.rows[0];
      return { ...base, tickets: [], counter: r ? { number: r.number, publicToken: r.public_token } : null };
    }
    const { rows } = await client.query<TicketRow>(
      `select ${TICKET_COLUMNS}
       from tickets t join branches b on b.id = t.branch_id
       where t.branch_id = $1 and t.business_date = ${BUSINESS_DATE}
         and t.status in ('waiting', 'ready', 'seen') and not t.is_test
         -- The hall calls people who collect at the counter; orders brought to a table or a car are not called.
         and ($2 = 'kitchen' or t.order_type = 'pickup')
       order by t.created_at
       limit 200`,
      [screen.branchId, screen.kind],
    );
    // The hall's screen shows numbers only: no names, notes, cars or what was ordered.
    const isKitchen = screen.kind === "kitchen";
    const lines = isKitchen ? await orderLines(client, rows.filter((r) => r.status === "waiting").map((r) => r.id)) : new Map<string, OrderLine[]>();
    return {
      ...base,
      counter: null,
      tickets: rows.map((r) => ({
        id: r.id,
        number: r.number,
        status: r.status,
        customerName: isKitchen ? r.customer_name : null,
        note: isKitchen ? r.note : null,
        orderType: r.order_type,
        tableLabel: isKitchen ? r.table_label : null,
        carDetails: isKitchen ? r.car_details : null,
        arrived: isKitchen && r.arrived_at !== null,
        since: (r.accepted_at ?? r.created_at).getTime(),
        wantedAt: r.wanted_at ? r.wanted_at.getTime() : null,
        lines: lines.get(r.id) ?? [],
      })),
    };
  });
}

/** A kitchen screen may mark its own branch's tickets ready; a waiting screen may not. */
export async function markReadyFromScreen(
  pool: Pool,
  token: string,
  ticketId: string,
): Promise<TransitionResult | { ok: false; reason: "forbidden" }> {
  const result = await withScreen(pool, token, async (client, screen) => {
    if (screen.kind !== "kitchen") return { ok: false, reason: "forbidden" } as const;
    return readyInTransaction(client, screen.establishmentId, ticketId, { branchId: screen.branchId, isTest: false });
  });
  return result ?? { ok: false, reason: "forbidden" };
}
