import { randomBytes, randomInt } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { enterTenant, isPgError, withDbContext } from "./db/tenant";
import { withTicketToken } from "./tickets";

/** How long after an order the customer can still link it to their card. */
export const LINK_WINDOW_DAYS = 3;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const programSchema = z.object({
  stampsRequired: z.coerce.number().int().min(2, "من 2 إلى 30 ختماً").max(30, "من 2 إلى 30 ختماً"),
  reward: z.string().trim().min(1, "اكتب المكافأة").max(100),
  active: z.boolean(),
});
export type ProgramInput = z.infer<typeof programSchema>;
export type Program = ProgramInput;

const cardTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
export const cardCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NP-Z2-9]{8}$/, "رمز البطاقة 8 أحرف");

function newCode(): string {
  let code = "";
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

export async function getProgram(pool: Pool, establishmentId: string): Promise<Program | null> {
  return withDbContext(pool, { establishmentId }, async (client) => programIn(client));
}

async function programIn(client: PoolClient): Promise<Program | null> {
  const { rows } = await client.query<{ stamps_required: number; reward: string; active: boolean }>(
    "select stamps_required, reward, active from loyalty_programs",
  );
  const r = rows[0];
  return r ? { stampsRequired: r.stamps_required, reward: r.reward, active: r.active } : null;
}

export async function saveProgram(pool: Pool, establishmentId: string, input: ProgramInput): Promise<void> {
  await withDbContext(pool, { establishmentId }, (client) =>
    client.query(
      `insert into loyalty_programs (establishment_id, stamps_required, reward, active) values ($1, $2, $3, $4)
       on conflict (establishment_id) do update
         set stamps_required = excluded.stamps_required, reward = excluded.reward, active = excluded.active, updated_at = now()`,
      [establishmentId, input.stampsRequired, input.reward, input.active],
    ),
  );
}

/** Earned stamps (collected, non-test orders) minus stamps spent on rewards, plus orders still on their way. */
async function balanceOf(client: PoolClient, cardId: string): Promise<{ balance: number; pending: number }> {
  const { rows } = await client.query<{ earned: number; pending: number; used: number }>(
    `select
       (select count(*)::int from loyalty_stamps s join tickets t on t.id = s.ticket_id
          where s.card_id = $1 and t.status = 'handed_over' and not t.is_test) as earned,
       (select count(*)::int from loyalty_stamps s join tickets t on t.id = s.ticket_id
          where s.card_id = $1 and t.status in ('waiting', 'ready', 'seen') and not t.is_test) as pending,
       (select coalesce(sum(stamps_used), 0)::int from loyalty_redemptions where card_id = $1) as used`,
    [cardId],
  );
  return { balance: rows[0].earned - rows[0].used, pending: rows[0].pending };
}

export type CardView = {
  token: string;
  code: string;
  establishmentName: string;
  establishmentSlug: string;
  stamps: number;
  pending: number;
  program: Program | null;
  /** Rewards ready to collect now. */
  rewardsAvailable: number;
};

async function cardView(client: PoolClient, card: { id: string; token: string; code: string }): Promise<CardView> {
  const program = await programIn(client);
  const { rows } = await client.query<{ name: string; slug: string }>(
    "select e.name, e.slug from establishments e where e.id = app_current_establishment()",
  );
  const { balance, pending } = await balanceOf(client, card.id);
  return {
    token: card.token,
    code: card.code,
    establishmentName: rows[0].name,
    establishmentSlug: rows[0].slug,
    stamps: balance,
    pending,
    program,
    rewardsAvailable: program?.active ? Math.floor(balance / program.stampsRequired) : 0,
  };
}

export type LinkResult =
  | { ok: true; card: CardView; linked: boolean }
  | { ok: false; reason: "not_found" | "no_program" | "not_eligible" | "card_not_found" | "already_linked" };

/**
 * From the customer's order page: link this order to their card (creating
 * the card when they have none). An order links once, to one card; it becomes
 * a stamp when it is handed over. A new card is created only for an order that
 * is not linked yet, under a lock on the order, so one order link cannot be
 * replayed to create cards without end.
 */
export async function linkTicketToCard(pool: Pool, ticketToken: string, cardToken: string | null): Promise<LinkResult> {
  if (cardToken !== null && !cardTokenSchema.safeParse(cardToken).success) return { ok: false, reason: "card_not_found" };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await withTicketToken(pool, ticketToken, async (client, ticket): Promise<LinkResult> => {
        const program = await programIn(client);
        if (!program?.active) return { ok: false, reason: "no_program" };
        const { rows: t } = await client.query<{ eligible: boolean }>(
          `select (status <> 'cancelled' and not is_test and created_at > now() - make_interval(days => $2)) as eligible
           from tickets where id = $1
           for update`,
          [ticket.id, LINK_WINDOW_DAYS],
        );
        if (!t[0].eligible) return { ok: false, reason: "not_eligible" };

        let card: { id: string; token: string; code: string } | undefined;
        if (cardToken) {
          const found = await client.query<{ id: string; token: string; code: string }>(
            "select id, token, code from loyalty_cards where token = $1",
            [cardToken],
          );
          card = found.rows[0];
          if (!card) return { ok: false, reason: "card_not_found" };
        } else {
          const { rowCount: alreadyLinked } = await client.query("select 1 from loyalty_stamps where ticket_id = $1", [ticket.id]);
          if (alreadyLinked) return { ok: false, reason: "already_linked" };
          const created = await client.query<{ id: string; token: string; code: string }>(
            "insert into loyalty_cards (establishment_id, token, code) values ($1, $2, $3) returning id, token, code",
            [ticket.establishmentId, randomBytes(16).toString("base64url"), newCode()],
          );
          card = created.rows[0];
        }
        const linked = await client.query(
          `insert into loyalty_stamps (establishment_id, card_id, ticket_id) values ($1, $2, $3)
           on conflict (ticket_id) do nothing`,
          [ticket.establishmentId, card.id, ticket.id],
        );
        return { ok: true, card: await cardView(client, card), linked: linked.rowCount === 1 };
      });
      return result ?? { ok: false, reason: "not_found" };
    } catch (error) {
      // A new card's random code collided with another card of the shop: try a new one.
      if (isPgError(error, "23505") && cardToken === null && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error("unreachable");
}

/** The customer's card page: /c/[slug]/[token]. */
export async function getCardByToken(pool: Pool, slug: string, token: string): Promise<CardView | null> {
  if (!cardTokenSchema.safeParse(token).success || !/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return null;
  return withDbContext(pool, { publicSlug: slug }, async (client) => {
    const { rows: e } = await client.query<{ id: string }>("select id from establishments where slug = $1", [slug]);
    if (!e[0]) return null;
    await enterTenant(client, e[0].id);
    const { rows } = await client.query<{ id: string; token: string; code: string }>(
      "select id, token, code from loyalty_cards where token = $1",
      [token],
    );
    return rows[0] ? cardView(client, rows[0]) : null;
  });
}

/** The customer deletes their card and its history (orders themselves are kept). */
export async function deleteCard(pool: Pool, slug: string, token: string): Promise<boolean> {
  if (!cardTokenSchema.safeParse(token).success || !/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return false;
  return withDbContext(pool, { publicSlug: slug }, async (client) => {
    const { rows: e } = await client.query<{ id: string }>("select id from establishments where slug = $1", [slug]);
    if (!e[0]) return false;
    await enterTenant(client, e[0].id);
    const res = await client.query("delete from loyalty_cards where token = $1", [token]);
    return res.rowCount === 1;
  });
}

export type StaffCard = { code: string; stamps: number; pending: number; rewardsAvailable: number; program: Program | null };

/** The cashier looks a card up by the code the customer shows. */
export async function findCardByCode(pool: Pool, establishmentId: string, code: string): Promise<StaffCard | null> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ id: string; token: string; code: string }>(
      "select id, token, code from loyalty_cards where code = $1",
      [code],
    );
    if (!rows[0]) return null;
    const view = await cardView(client, rows[0]);
    return { code: view.code, stamps: view.stamps, pending: view.pending, rewardsAvailable: view.rewardsAvailable, program: view.program };
  });
}

export type RedeemResult =
  | { ok: true; reward: string; stampsLeft: number }
  | { ok: false; reason: "card_not_found" | "no_program" | "not_enough_stamps" };

/**
 * Gives one reward. A per-card transaction lock covers the balance check and
 * the insert, so two cashiers pressing at the same moment cannot spend the
 * same stamps twice: the second waits, then sees the first redemption.
 * (An advisory lock, because the app role has no UPDATE right on cards,
 * which SELECT ... FOR UPDATE would need.)
 */
export async function redeemReward(pool: Pool, establishmentId: string, code: string, userId: string): Promise<RedeemResult> {
  return withDbContext(pool, { establishmentId, userId }, async (client): Promise<RedeemResult> => {
    const { rows } = await client.query<{ id: string }>("select id from loyalty_cards where code = $1", [code]);
    const card = rows[0];
    if (!card) return { ok: false, reason: "card_not_found" };
    await client.query("select pg_advisory_xact_lock(hashtextextended('loyalty_card:' || $1, 0))", [card.id]);
    const program = await programIn(client);
    if (!program?.active) return { ok: false, reason: "no_program" };
    const { balance } = await balanceOf(client, card.id);
    if (balance < program.stampsRequired) return { ok: false, reason: "not_enough_stamps" };
    await client.query(
      `insert into loyalty_redemptions (establishment_id, card_id, stamps_used, reward, redeemed_by)
       values ($1, $2, $3, $4, $5)`,
      [establishmentId, card.id, program.stampsRequired, program.reward, userId],
    );
    return { ok: true, reward: program.reward, stampsLeft: balance - program.stampsRequired };
  });
}

export type LoyaltyStats = { cards: number; activeCards: number; redemptions: number };

/** For the reports: cards, cards with a stamp in the period, rewards given in the period. */
export async function loyaltyStats(pool: Pool, establishmentId: string, days: number): Promise<LoyaltyStats> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<LoyaltyStats>(
      `select (select count(*)::int from loyalty_cards) as "cards",
              (select count(distinct s.card_id)::int from loyalty_stamps s join tickets t on t.id = s.ticket_id
                 where t.status = 'handed_over' and not t.is_test and t.handed_over_at > now() - make_interval(days => $1)) as "activeCards",
              (select count(*)::int from loyalty_redemptions where created_at > now() - make_interval(days => $1)) as "redemptions"`,
      [days],
    );
    return rows[0];
  });
}
