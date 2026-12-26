import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { IDEMPOTENCY_TTL_HOURS, type ApiPrincipal } from "./api-keys";
import { isPgError, withDbContext } from "./db/tenant";
import { listBranches } from "./establishments";
import { acceptOrder } from "./orders";
import {
  TICKET_COLUMNS,
  cancelTicket,
  getTicket,
  insertTicket,
  markHandedOver,
  markReady,
  markReadyByNumber,
  orderLines,
  toTicket,
  type OrderLine,
  type Ticket,
  type TicketRow,
  type TicketScope,
  type TransitionResult,
} from "./tickets";

/**
 * The POS API's operations, independent of HTTP. Every call is limited to the
 * key's establishment, to its branch when the key has one, and to test or live
 * tickets according to the key: a test key can never touch a real ticket.
 */

export type ApiResult = {
  status: number;
  body: unknown;
  /** True when the response was replayed for a repeated Idempotency-Key. */
  replayed?: boolean;
};

export type FieldError = { field: string; message: string };

export const apiError = (status: number, code: string, message: string, fields?: FieldError[]): ApiResult => ({
  status,
  body: { error: fields ? { code, message, fields } : { code, message } },
});

/** Turns schema issues into "field: message" pairs a POS developer can act on. */
export function fieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.map((issue) => {
    if (issue.code === "unrecognized_keys") {
      return { field: issue.keys.join(", "), message: "Unknown field" };
    }
    return { field: issue.path.join(".") || "body", message: issue.message };
  });
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

const numberSchema = z
  .string({ error: "Required, a string" })
  .trim()
  .regex(/^[A-Za-z0-9-]{1,10}$/, "1 to 10 characters: English letters, digits or hyphen");

/** Unknown fields are refused, so a body cannot set anything the API does not offer (e.g. status). */
export const createTicketBodySchema = z
  .object({
    branch_id: z.uuid("Must be a branch id (UUID)").optional(),
    number: numberSchema,
    customer_name: optionalText(60),
    note: optionalText(200),
    external_ref: optionalText(100),
    /** Riyals as text, so no amount is ever rounded on the way. */
    total: z.string().trim().regex(/^\d{1,6}(\.\d{1,2})?$/, 'An amount in riyals as text, e.g. "25.50"').nullish(),
  })
  .strict();

export const readyByNumberBodySchema = z
  .object({ branch_id: z.uuid("Must be a branch id (UUID)").optional(), number: numberSchema })
  .strict();

/** 1-200 visible ASCII characters, e.g. a UUID or the POS order id. */
export const idempotencyKeySchema = z.string().regex(/^[\x21-\x7E]{1,200}$/, "1 to 200 visible ASCII characters");

export type ApiTicket = {
  id: string;
  branch_id: string;
  number: string;
  status: Ticket["status"];
  customer_name: string | null;
  note: string | null;
  external_ref: string | null;
  customer_url: string;
  test: boolean;
  created_at: string;
  ready_at: string | null;
  seen_at: string | null;
  coming_at: string | null;
  handed_over_at: string | null;
  cancelled_at: string | null;
  source: "shop" | "online";
  order_type: Ticket["orderType"];
  table: string | null;
  car_details: string | null;
  wanted_at: string | null;
  arrived_at: string | null;
  subtotal: string | null;
  discount: string;
  total: string | null;
  promo_code: string | null;
  paid_with: Ticket["paidMethod"];
};

/** What was ordered, returned with a single ticket. */
export type ApiOrderItem = { name_ar: string; name_en: string | null; options: string[]; unit_price: string; quantity: number };

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toApiTicket(t: Ticket, baseUrl: string): ApiTicket {
  return {
    id: t.id,
    branch_id: t.branchId,
    number: t.number,
    status: t.status,
    customer_name: t.customerName,
    note: t.note,
    external_ref: t.externalRef,
    customer_url: `${baseUrl}/t/${t.publicToken}`,
    test: t.isTest,
    created_at: t.createdAt.toISOString(),
    ready_at: iso(t.readyAt),
    seen_at: iso(t.seenAt),
    coming_at: iso(t.comingAt),
    handed_over_at: iso(t.handedOverAt),
    cancelled_at: iso(t.cancelledAt),
    source: t.online ? "online" : "shop",
    order_type: t.orderType,
    table: t.tableLabel,
    car_details: t.carDetails,
    wanted_at: iso(t.wantedAt),
    arrived_at: iso(t.arrivedAt),
    subtotal: t.subtotal,
    discount: t.discount,
    total: t.total,
    promo_code: t.promoCode,
    paid_with: t.paidMethod,
  };
}

const toApiItems = (lines: OrderLine[]): ApiOrderItem[] =>
  lines.map((line) => ({
    name_ar: line.nameAr,
    name_en: line.nameEn,
    options: line.options.map((option) => option.ar),
    unit_price: line.unitPrice,
    quantity: line.quantity,
  }));

const scopeOf = (principal: ApiPrincipal): TicketScope => ({
  branchId: principal.branchId ?? undefined,
  isTest: principal.isTest,
});

export async function listBranchesForKey(pool: Pool, principal: ApiPrincipal): Promise<ApiResult> {
  const branches = await listBranches(pool, principal.establishmentId);
  const visible = principal.branchId ? branches.filter((b) => b.id === principal.branchId) : branches;
  return { status: 200, body: { data: visible.map((b) => ({ id: b.id, name: b.name })) } };
}

/**
 * Which branch a request acts on. A branch key always uses its own branch and
 * refuses any other; an establishment-wide key needs branch_id unless the
 * establishment has a single branch.
 */
async function resolveBranch(
  pool: Pool,
  principal: ApiPrincipal,
  requested: string | undefined,
): Promise<{ ok: true; branchId: string } | { ok: false; result: ApiResult }> {
  if (principal.branchId) {
    if (requested && requested !== principal.branchId) {
      return { ok: false, result: apiError(403, "branch_forbidden", "This API key is limited to another branch") };
    }
    return { ok: true, branchId: principal.branchId };
  }
  if (requested) return { ok: true, branchId: requested };
  const branches = await listBranches(pool, principal.establishmentId);
  if (branches.length === 1) return { ok: true, branchId: branches[0].id };
  return {
    ok: false,
    result: apiError(400, "invalid_request", "branch_id is required for this key", [
      { field: "branch_id", message: "Required: this establishment has several branches" },
    ]),
  };
}

/**
 * Creates a ticket. With an Idempotency-Key, a repeat of the same request
 * returns the first response instead of creating a second ticket, and a
 * different request under the same key is refused. The check, the insert and
 * the stored response share one transaction, serialised per key, so two
 * concurrent retries cannot both create a ticket.
 */
export async function createTicketForKey(
  pool: Pool,
  principal: ApiPrincipal,
  body: unknown,
  idempotencyKey: string | null,
  baseUrl: string,
): Promise<ApiResult> {
  const parsed = createTicketBodySchema.safeParse(body);
  if (!parsed.success) return apiError(400, "invalid_request", "Invalid request body", fieldErrors(parsed.error));
  const branch = await resolveBranch(pool, principal, parsed.data.branch_id);
  if (!branch.ok) return branch.result;

  const input = {
    branchId: branch.branchId,
    number: parsed.data.number,
    customerName: parsed.data.customer_name,
    note: parsed.data.note,
    externalRef: parsed.data.external_ref,
    // Only when sent, so a retry made before this field existed still matches its first request.
    ...(parsed.data.total ? { total: parsed.data.total } : {}),
  };
  const requestHash = createHash("sha256").update(JSON.stringify(["POST /tickets", input])).digest();

  try {
    return await withDbContext(pool, { establishmentId: principal.establishmentId }, async (client): Promise<ApiResult> => {
      if (idempotencyKey) {
        await client.query("select pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))", [
          principal.keyId,
          idempotencyKey,
        ]);
        await client.query(
          `delete from api_idempotency
           where api_key_id = $1 and idempotency_key = $2 and created_at <= now() - make_interval(hours => $3)`,
          [principal.keyId, idempotencyKey, IDEMPOTENCY_TTL_HOURS],
        );
        const { rows } = await client.query<{ request_hash: Buffer; status_code: number; response: unknown }>(
          "select request_hash, status_code, response from api_idempotency where api_key_id = $1 and idempotency_key = $2",
          [principal.keyId, idempotencyKey],
        );
        const stored = rows[0];
        if (stored) {
          if (!stored.request_hash.equals(requestHash)) {
            return apiError(
              422,
              "idempotency_key_reused",
              "This Idempotency-Key was already used with a different request",
            );
          }
          return { status: stored.status_code, body: stored.response, replayed: true };
        }
      }
      const created = await insertTicket(client, principal.establishmentId, input, "api", principal.isTest);
      if (!created.ok) {
        return apiError(400, "invalid_request", "Unknown branch", [{ field: "branch_id", message: "No such branch" }]);
      }
      const result: ApiResult = { status: 201, body: toApiTicket(created.ticket, baseUrl) };
      if (idempotencyKey) {
        await client.query(
          `insert into api_idempotency (establishment_id, api_key_id, idempotency_key, request_hash, status_code, response)
           values ($1, $2, $3, $4, $5, $6)`,
          [principal.establishmentId, principal.keyId, idempotencyKey, requestHash, result.status, JSON.stringify(result.body)],
        );
      }
      return result;
    });
  } catch (error) {
    if (isPgError(error, "23505")) {
      return apiError(409, "number_taken", "This order number is already in use today in this branch");
    }
    throw error;
  }
}

export async function getTicketForKey(
  pool: Pool,
  principal: ApiPrincipal,
  ticketId: string,
  baseUrl: string,
): Promise<ApiResult> {
  if (!z.uuid().safeParse(ticketId).success) return notFound();
  const ticket = await getTicket(pool, principal.establishmentId, ticketId, scopeOf(principal));
  if (!ticket) return notFound();
  const lines = await withDbContext(pool, { establishmentId: principal.establishmentId }, (client) => orderLines(client, [ticketId]));
  return { status: 200, body: { ...toApiTicket(ticket, baseUrl), items: toApiItems(lines.get(ticketId) ?? []) } };
}

/** Online orders waiting for the shop to accept them, oldest first, for a system that polls instead of using webhooks. */
export async function listPlacedForKey(pool: Pool, principal: ApiPrincipal, baseUrl: string): Promise<ApiResult> {
  const { branchId, isTest } = scopeOf(principal);
  const placed = await withDbContext(pool, { establishmentId: principal.establishmentId }, async (client) => {
    const { rows } = await client.query<TicketRow>(
      `select ${TICKET_COLUMNS} from tickets t
       where t.status = 'placed' and ($1::uuid is null or t.branch_id = $1) and t.is_test = $2
       order by t.created_at limit 100`,
      [branchId ?? null, isTest ?? false],
    );
    const lines = await orderLines(client, rows.map((r) => r.id));
    return rows.map((r) => ({ ...toApiTicket(toTicket(r), baseUrl), items: toApiItems(lines.get(r.id) ?? []) }));
  });
  return { status: 200, body: { data: placed } };
}

const notFound = () => apiError(404, "not_found", "Ticket not found");

function transitionResult(result: TransitionResult, baseUrl: string): ApiResult {
  if (result.ok) return { status: 200, body: { ...toApiTicket(result.ticket, baseUrl), changed: result.changed } };
  if (result.reason === "not_found") return notFound();
  return apiError(409, "invalid_state", "The ticket can no longer move to this status");
}

export type TicketAction = "accept" | "ready" | "handed_over" | "cancel";

export async function transitionTicketForKey(
  pool: Pool,
  principal: ApiPrincipal,
  ticketId: string,
  action: TicketAction,
  baseUrl: string,
): Promise<ApiResult> {
  if (!z.uuid().safeParse(ticketId).success) return notFound();
  const scope = scopeOf(principal);
  const est = principal.establishmentId;
  const result =
    action === "accept"
      ? await acceptOrder(pool, est, ticketId, scope)
      : action === "ready"
      ? await markReady(pool, est, ticketId, scope)
      : action === "handed_over"
        ? await markHandedOver(pool, est, ticketId, scope)
        : await cancelTicket(pool, est, ticketId, scope);
  return transitionResult(result, baseUrl);
}

export async function readyByNumberForKey(
  pool: Pool,
  principal: ApiPrincipal,
  body: unknown,
  baseUrl: string,
): Promise<ApiResult> {
  const parsed = readyByNumberBodySchema.safeParse(body);
  if (!parsed.success) return apiError(400, "invalid_request", "Invalid request body", fieldErrors(parsed.error));
  const branch = await resolveBranch(pool, principal, parsed.data.branch_id);
  if (!branch.ok) return branch.result;
  const result = await markReadyByNumber(pool, principal.establishmentId, branch.branchId, parsed.data.number, principal.isTest);
  return transitionResult(result, baseUrl);
}
