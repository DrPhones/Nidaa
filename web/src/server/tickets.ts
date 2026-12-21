import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { afterCommit, enterTenant, isPgError, withDbContext } from "./db/tenant";
import { wakeBackgroundWork } from "./platform";
import { enqueueTicketEvent } from "./webhooks";
import { isPushServiceEndpoint } from "./web-pusher";

/** First ring when the order is ready, then again if the customer has not looked. */
export const RING_SCHEDULE_MINUTES = [0, 1, 2, 4];
export const MAX_SUBSCRIPTIONS_PER_TICKET = 5;

export type TicketStatus = "waiting" | "ready" | "seen" | "handed_over" | "cancelled";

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
});
export type TicketInput = z.infer<typeof ticketInputSchema>;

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
};

/** Limits a ticket operation to one branch and/or to test or live tickets. */
export type TicketScope = { branchId?: string; isTest?: boolean };

type TicketRow = {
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
};

const TICKET_COLUMNS =
  "t.id, t.branch_id, t.number, t.customer_name, t.note, t.external_ref, t.public_token, t.status, t.created_at, t.ready_at, " +
  "t.seen_at, t.handed_over_at, t.cancelled_at, t.coming_at, t.is_test";

/** SQL condition for a TicketScope passed as $2 (branch id) and $3 (is_test). */
const SCOPE_SQL = "($2::uuid is null or t.branch_id = $2) and ($3::boolean is null or t.is_test = $3)";
const scopeParams = (scope: TicketScope = {}) => [scope.branchId ?? null, scope.isTest ?? null];

function toTicket(r: TicketRow): Ticket {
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
  };
}

/** The branch's current business day: the local date, rolled back before the day-start hour. */
const BUSINESS_DATE = `((now() at time zone b.timezone) - (b.business_day_starts_at - time '00:00'))::date`;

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
  input: TicketInput,
  via: "dashboard" | "api" | "screen",
  isTest = false,
): Promise<CreateTicketResult> {
  const { rows } = await client.query<TicketRow>(
    `insert into tickets as t
       (establishment_id, branch_id, business_date, number, customer_name, note, external_ref, public_token, created_via, is_test)
     select $1, b.id, ${BUSINESS_DATE}, $3, $4, $5, $6, $7, $8, $9 from branches b where b.id = $2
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
    ],
  );
  // No row: the branch does not exist in this establishment (RLS hides others).
  if (!rows[0]) return { ok: false, reason: "branch_not_found" };
  return { ok: true, ticket: toTicket(rows[0]) };
}

export async function createTicket(
  pool: Pool,
  establishmentId: string,
  input: TicketInput,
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

/** Today's tickets for one branch, active first. */
export async function listTodayTickets(pool: Pool, establishmentId: string, branchId: string): Promise<Ticket[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<TicketRow>(
      `select ${TICKET_COLUMNS} from tickets t join branches b on b.id = t.branch_id
       where t.branch_id = $1 and t.business_date = ${BUSINESS_DATE}
       order by case t.status when 'waiting' then 0 when 'ready' then 1 when 'seen' then 2 else 3 end, t.created_at desc
       limit 500`,
      [branchId],
    );
    return rows.map(toTicket);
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
  if (row.status === "cancelled") return { ok: false, reason: "invalid_state" };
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
        `update tickets t set status = $2, ${stamp} = now() where t.id = $1 returning ${TICKET_COLUMNS}`,
        [ticketId, target],
      );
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
export const cancelTicket = (pool: Pool, establishmentId: string, ticketId: string, scope?: TicketScope) =>
  moveTo(pool, establishmentId, ticketId, "cancelled", scope);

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
  loyalty: { stampsRequired: number; reward: string } | null;
  coming: boolean;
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
      coming: boolean;
    }>(
      `select t.number, t.status, e.name as e_name, e.slug as e_slug, b.name as b_name, b.maps_url as b_maps_url,
              exists (select 1 from ratings r where r.ticket_id = t.id) as rated,
              coalesce(t.handed_over_at > now() - make_interval(days => $2), false) as in_window,
              e.google_review_url, lp.stamps_required, lp.reward, t.coming_at is not null as coming
       from tickets t join establishments e on e.id = t.establishment_id join branches b on b.id = t.branch_id
       left join loyalty_programs lp on lp.establishment_id = t.establishment_id and lp.active and not t.is_test
       where t.id = $1`,
      [ticket.id, RATING_WINDOW_DAYS],
    );
    const r = rows[0];
    return {
      number: r.number,
      status: r.status,
      establishmentName: r.e_name,
      establishmentSlug: r.e_slug,
      branchName: r.b_name,
      branchMapsUrl: r.b_maps_url,
      canRate: r.status === "handed_over" && r.in_window && !r.rated,
      rated: r.rated,
      googleReviewUrl: r.rated ? r.google_review_url : null,
      loyalty: r.stamps_required && r.reward ? { stampsRequired: r.stamps_required, reward: r.reward } : null,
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
    if (!["waiting", "ready"].includes(rows[0].status)) return { ok: false, reason: "closed" };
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

export type ScreenView = {
  kind: ScreenKind;
  name: string;
  establishmentName: string;
  branchName: string;
  tickets: { id: string; number: string; status: TicketStatus; customerName: string | null; note: string | null }[];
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
    const meta = await client.query<{ s_name: string; e_name: string; b_name: string }>(
      `select s.name as s_name, e.name as e_name, b.name as b_name
       from screens s join establishments e on e.id = s.establishment_id join branches b on b.id = s.branch_id
       where s.id = $1`,
      [screen.id],
    );
    const base = { kind: screen.kind, name: meta.rows[0].s_name, establishmentName: meta.rows[0].e_name, branchName: meta.rows[0].b_name };
    if (screen.kind === "counter") {
      // The counter screen shows only the newest open order not yet opened by its
      // customer, never a list or names.
      const latest = await client.query<{ number: string; public_token: string }>(
        `select t.number, t.public_token from tickets t
         where t.branch_id = $1 and t.status = 'waiting' and not t.is_test and t.opened_at is null
           and t.created_at > now() - make_interval(mins => $2)
         order by t.created_at desc limit 1`,
        [screen.branchId, COUNTER_SHOW_MINUTES],
      );
      const r = latest.rows[0];
      return { ...base, tickets: [], counter: r ? { number: r.number, publicToken: r.public_token } : null };
    }
    const { rows } = await client.query<{
      id: string;
      number: string;
      status: TicketStatus;
      customer_name: string | null;
      note: string | null;
    }>(
      `select t.id, t.number, t.status, t.customer_name, t.note
       from tickets t join branches b on b.id = t.branch_id
       where t.branch_id = $1 and t.business_date = ${BUSINESS_DATE}
         and t.status in ('waiting', 'ready', 'seen') and not t.is_test
       order by t.created_at
       limit 200`,
      [screen.branchId],
    );
    const isKitchen = screen.kind === "kitchen";
    return {
      ...base,
      counter: null,
      tickets: rows.map((r) => ({
        id: r.id,
        number: r.number,
        status: r.status,
        customerName: isKitchen ? r.customer_name : null,
        note: isKitchen ? r.note : null,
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
