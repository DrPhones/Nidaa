import type { Pool } from "pg";
import { z } from "zod";
import { afterCommit, enterTenant, withDbContext } from "./db/tenant";
import { wakeBackgroundWork } from "./platform";
import type { PushSubscriptionInput } from "./tickets";

/**
 * Messages from the shop to card holders who switched them on. Free of charge:
 * they travel as browser notifications, not SMS. Consent is per card and per
 * device, given and withdrawn by the customer on their own card page.
 */

export const MAX_DEVICES_PER_CARD = 5;
const DEVICES_PER_JOB = 50;

const cardToken = /^[A-Za-z0-9_-]{22}$/;
const shopSlug = /^[a-z0-9][a-z0-9-]{2,39}$/;

async function withCard<T>(pool: Pool, slug: string, token: string, work: (client: import("pg").PoolClient, card: { id: string; establishmentId: string }) => Promise<T>): Promise<T | null> {
  if (!cardToken.test(token) || !shopSlug.test(slug)) return null;
  return withDbContext(pool, { publicSlug: slug }, async (client) => {
    const { rows: shops } = await client.query<{ id: string }>("select id from establishments where slug = $1", [slug]);
    if (!shops[0]) return null;
    await enterTenant(client, shops[0].id);
    const { rows } = await client.query<{ id: string }>("select id from loyalty_cards where token = $1", [token]);
    return rows[0] ? work(client, { id: rows[0].id, establishmentId: shops[0].id }) : null;
  });
}

export async function subscribeCard(pool: Pool, slug: string, token: string, subscription: PushSubscriptionInput): Promise<"ok" | "not_found" | "too_many"> {
  const result = await withCard(pool, slug, token, async (client, card) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended('card-devices:' || $1, 0))", [card.id]);
    const { rows } = await client.query<{ n: number }>("select count(*)::int as n from card_subscriptions where card_id = $1 and endpoint <> $2", [card.id, subscription.endpoint]);
    if (rows[0].n >= MAX_DEVICES_PER_CARD) return "too_many" as const;
    await client.query(
      `insert into card_subscriptions (establishment_id, card_id, endpoint, p256dh, auth) values ($1, $2, $3, $4, $5)
       on conflict (card_id, endpoint) do nothing`,
      [card.establishmentId, card.id, subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth],
    );
    return "ok" as const;
  });
  return result ?? "not_found";
}

/** Switches the shop's messages off on this device. */
export async function unsubscribeCard(pool: Pool, slug: string, token: string, endpoint: string): Promise<boolean> {
  const result = await withCard(pool, slug, token, async (client, card) => {
    await client.query("delete from card_subscriptions where card_id = $1 and endpoint = $2", [card.id, endpoint]);
    return true;
  });
  return result ?? false;
}

export const campaignSchema = z.object({
  title: z.string().trim().min(1, "اكتب العنوان").max(60, "العنوان حتى 60 حرفاً"),
  body: z.string().trim().min(1, "اكتب الرسالة").max(180, "الرسالة حتى 180 حرفاً"),
});

export type Campaign = { id: string; title: string; body: string; createdAt: Date; recipients: number; sent: number };

/** Card holders who receive messages now, and whether the shop may send one today. */
export async function campaignStatus(pool: Pool, establishmentId: string): Promise<{ subscribers: number; canSend: boolean; recent: Campaign[] }> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ subscribers: number; can_send: boolean }>(
      `select (select count(distinct card_id)::int from card_subscriptions) as subscribers,
              not exists (select 1 from campaigns where created_at > now() - interval '24 hours') as can_send`,
    );
    const recent = await client.query<{ id: string; title: string; body: string; created_at: Date; recipients: number; sent: number }>(
      "select id, title, body, created_at, recipients, sent from campaigns order by created_at desc limit 20",
    );
    return {
      subscribers: rows[0].subscribers,
      canSend: rows[0].can_send,
      recent: recent.rows.map((r) => ({ id: r.id, title: r.title, body: r.body, createdAt: r.created_at, recipients: r.recipients, sent: r.sent })),
    };
  });
}

export type SendResult = { ok: true; devices: number } | { ok: false; reason: "too_soon" | "nobody" };

/** Queues a message to every subscribed device. One a day per shop: customers who feel spammed delete the card. */
export async function sendCampaign(pool: Pool, establishmentId: string, actingUserId: string, input: z.infer<typeof campaignSchema>): Promise<SendResult> {
  return withDbContext(pool, { establishmentId, userId: actingUserId }, async (client): Promise<SendResult> => {
    await client.query("select pg_advisory_xact_lock(hashtextextended('campaign:' || $1, 0))", [establishmentId]);
    const { rowCount: today } = await client.query("select 1 from campaigns where created_at > now() - interval '24 hours'");
    if (today) return { ok: false, reason: "too_soon" };
    const { rows: devices } = await client.query<{ id: string }>("select id from card_subscriptions order by created_at limit 20000");
    if (devices.length === 0) return { ok: false, reason: "nobody" };
    const { rows } = await client.query<{ id: string }>(
      "insert into campaigns (establishment_id, title, body, created_by, recipients) values ($1, $2, $3, $4, $5) returning id",
      [establishmentId, input.title, input.body, actingUserId, devices.length],
    );
    const chunks: string[][] = [];
    for (let i = 0; i < devices.length; i += DEVICES_PER_JOB) chunks.push(devices.slice(i, i + DEVICES_PER_JOB).map((d) => d.id));
    for (const chunk of chunks) {
      await client.query("insert into jobs (establishment_id, kind, campaign_id, card_subscription_ids) values ($1, 'campaign_push', $2, $3)", [establishmentId, rows[0].id, chunk]);
    }
    afterCommit(client, wakeBackgroundWork);
    return { ok: true, devices: devices.length };
  });
}
