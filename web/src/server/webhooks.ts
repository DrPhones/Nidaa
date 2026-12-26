import { createHmac, timingSafeEqual } from "node:crypto";
import { BlockList, isIP } from "node:net";
import type { Pool, PoolClient } from "pg";
import { afterCommit, withDbContext } from "./db/tenant";
import { wakeBackgroundWork } from "./platform";

export const MAX_WEBHOOK_ENDPOINTS = 5;
/** A receiver should refuse a signature older than this (replay protection). */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export const WEBHOOK_EVENT_TYPES = ["ticket.placed", "ticket.accepted", "ticket.ready", "ticket.seen", "ticket.handed_over", "ticket.cancelled"] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

// ---- Secrets and signatures ----

/** The server key the per-endpoint secrets are derived from (WEBHOOK_SECRET_KEY, at least 32 characters). */
export function loadWebhookKey(value: string | undefined): Buffer | null {
  if (!value || value.length < 32) return null;
  return Buffer.from(value, "utf8");
}

/**
 * The endpoint's signing secret. Derived, never stored: the database alone is
 * not enough to forge a webhook, and a new secret only needs a new version.
 */
export function webhookSecret(serverKey: Buffer, endpointId: string, version: number): string {
  const mac = createHmac("sha256", serverKey).update(`nidaa-webhook:${endpointId}:${version}`).digest("base64url");
  return `whsec_${mac}`;
}

const signatureOf = (secret: string, timestamp: number, body: string) =>
  createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

/** The `Nidaa-Signature` header: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`. */
export function signWebhook(secret: string, timestamp: number, body: string): string {
  return `t=${timestamp},v1=${signatureOf(secret, timestamp, body)}`;
}

/**
 * What a receiver does (and what the docs describe): recompute the HMAC over
 * the raw body, compare in constant time, and refuse old timestamps.
 */
export function verifyWebhookSignature(
  secret: string,
  header: string | null,
  body: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = SIGNATURE_TOLERANCE_SECONDS,
): boolean {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.trim().split("=", 2) as [string, string | undefined]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  if (!Number.isInteger(t) || Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const expected = Buffer.from(signatureOf(secret, t, body), "hex");
  return parts
    .filter(([k, v]) => k === "v1" && v && /^[0-9a-f]{64}$/.test(v))
    .some(([, v]) => timingSafeEqual(Buffer.from(v as string, "hex"), expected));
}

// ---- Where a webhook may go (SSRF protection) ----

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

/** True for loopback, private, link-local, metadata, multicast, reserved and documentation addresses. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return isBlockedAddress(mapped[1]);
    if (/^::ffff:/i.test(address)) return true;
  }
  return blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; message: string };

/**
 * A webhook URL must be https on the default port, without credentials, and
 * must not name a local host or a blocked address. The address a host name
 * resolves to is checked again when connecting (see webhook-sender.ts).
 */
export function checkWebhookUrl(raw: string): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, message: "رابط غير صالح" };
  }
  if (url.protocol !== "https:") return { ok: false, message: "يجب أن يبدأ الرابط بـ https://" };
  if (url.username || url.password) return { ok: false, message: "لا تضع اسم مستخدم أو كلمة مرور في الرابط" };
  if (url.port && url.port !== "443") return { ok: false, message: "استخدم المنفذ الافتراضي 443" };
  if (url.href.length > 500) return { ok: false, message: "الرابط أطول من 500 حرف" };
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (host === "localhost" || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host) || !host.includes(".") && !isIP(host)) {
    return { ok: false, message: "يجب أن يكون الخادم عاماً على الإنترنت" };
  }
  if (isIP(host) && isBlockedAddress(host)) return { ok: false, message: "يجب أن يكون الخادم عاماً على الإنترنت" };
  return { ok: true, url };
}

// ---- Endpoints ----

export type WebhookEndpoint = {
  id: string;
  url: string;
  isTest: boolean;
  createdAt: Date;
  lastAttemptAt: Date | null;
  lastStatus: number | null;
  lastDelivered: boolean | null;
};

export type CreateEndpointResult =
  | { ok: true; secret: string; endpoint: { id: string; url: string; isTest: boolean } }
  | { ok: false; reason: "invalid_url"; message: string }
  | { ok: false; reason: "too_many" };

export async function createWebhookEndpoint(
  pool: Pool,
  establishmentId: string,
  input: { url: string; isTest: boolean },
  serverKey: Buffer,
): Promise<CreateEndpointResult> {
  const checked = checkWebhookUrl(input.url);
  if (!checked.ok) return { ok: false, reason: "invalid_url", message: checked.message };
  return withDbContext(pool, { establishmentId }, async (client): Promise<CreateEndpointResult> => {
    await client.query("select pg_advisory_xact_lock(hashtextextended('webhooks:' || $1, 0))", [establishmentId]);
    const { rows: count } = await client.query<{ n: number }>(
      "select count(*)::int as n from webhook_endpoints where disabled_at is null",
    );
    if (count[0].n >= MAX_WEBHOOK_ENDPOINTS) return { ok: false, reason: "too_many" };
    const { rows } = await client.query<{ id: string; url: string; is_test: boolean; secret_version: number }>(
      `insert into webhook_endpoints (establishment_id, url, is_test) values ($1, $2, $3)
       returning id, url, is_test, secret_version`,
      [establishmentId, checked.url.href, input.isTest],
    );
    const row = rows[0];
    return {
      ok: true,
      secret: webhookSecret(serverKey, row.id, row.secret_version),
      endpoint: { id: row.id, url: row.url, isTest: row.is_test },
    };
  });
}

export async function listWebhookEndpoints(pool: Pool, establishmentId: string): Promise<WebhookEndpoint[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{
      id: string;
      url: string;
      is_test: boolean;
      created_at: Date;
      last_attempt_at: Date | null;
      last_status: number | null;
      delivered: boolean | null;
    }>(
      `select e.id, e.url, e.is_test, e.created_at, d.next_attempt_at as last_attempt_at, d.last_status,
              d.delivered_at is not null as delivered
       from webhook_endpoints e
       left join lateral (
         select next_attempt_at, last_status, delivered_at from webhook_deliveries
         where endpoint_id = e.id and attempts > 0 order by created_at desc limit 1
       ) d on true
       where e.disabled_at is null order by e.created_at`,
    );
    return rows.map((r) => ({
      id: r.id,
      url: r.url,
      isTest: r.is_test,
      createdAt: r.created_at,
      lastAttemptAt: r.last_attempt_at,
      lastStatus: r.last_status,
      lastDelivered: r.last_attempt_at ? r.delivered : null,
    }));
  });
}

export async function disableWebhookEndpoint(pool: Pool, establishmentId: string, endpointId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query(
      "update webhook_endpoints set disabled_at = now() where id = $1 and disabled_at is null",
      [endpointId],
    );
    return res.rowCount === 1;
  });
}

// ---- Events ----

/**
 * Queues one delivery per active endpoint of the ticket's establishment, in
 * the caller's transaction (the ticket change and its events commit
 * together). Test tickets go to test endpoints only, live tickets to live
 * endpoints only. The payload leaves out the customer's name and note.
 */
export async function enqueueTicketEvent(client: PoolClient, ticketId: string, type: WebhookEventType): Promise<void> {
  if ((await queueTicketEvent(client, ticketId, type)) > 0) afterCommit(client, wakeBackgroundWork);
}

/** The rows alone, for the background worker, which runs what is due by itself. Returns how many were queued. */
export async function queueTicketEvent(client: PoolClient, ticketId: string, type: WebhookEventType): Promise<number> {
  const queued = await client.query(
    `insert into webhook_deliveries (establishment_id, endpoint_id, event_type, payload)
     select t.establishment_id, e.id, $2,
            jsonb_build_object('ticket', jsonb_build_object(
              'id', t.id, 'branch_id', t.branch_id, 'number', t.number, 'status', t.status,
              'external_ref', t.external_ref, 'test', t.is_test, 'created_at', t.created_at,
              'ready_at', t.ready_at, 'seen_at', t.seen_at, 'handed_over_at', t.handed_over_at,
              'cancelled_at', t.cancelled_at))
     from tickets t
     join webhook_endpoints e on e.establishment_id = t.establishment_id and e.disabled_at is null and e.is_test = t.is_test
     where t.id = $1`,
    [ticketId, type],
  );
  return queued.rowCount ?? 0;
}
