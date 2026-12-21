import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { withDbContext } from "../db/tenant";

export const CODE_TTL_MINUTES = 10;
export const MAX_ATTEMPTS_PER_CODE = 5;
export const MAX_CODES_PER_EMAIL = 3;
export const MAX_CODES_PER_IP = 10;
export const RATE_WINDOW_MINUTES = 15;
/**
 * Daily caps on top of the 15-minute window. With 5 guesses per code they bound a
 * targeted guess at 50 a day per email (about 0.15% over 30 days for a 6-digit
 * code), and stop anyone from filling a victim's inbox with codes.
 */
export const MAX_CODES_PER_EMAIL_PER_DAY = 10;
export const MAX_CODES_PER_IP_PER_DAY = 30;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits, as phone keyboards type them, become 0-9. */
function westernDigits(value: string): string {
  return value.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 0xf));
}

const codeSchema = z.string().transform(westernDigits).pipe(z.string().trim().regex(/^[0-9]{6}$/));

export interface LoginCodeSender {
  /** Delivers the code. `idempotencyKey` is stable for this one code. */
  send(email: string, code: string, idempotencyKey: string): Promise<void>;
}

export type RequestCodeResult =
  | { ok: true; email: string }
  | { ok: false; reason: "invalid_email" | "rate_limited" | "daily_limit" };

export type VerifyCodeResult =
  | { ok: true; userId: string; email: string }
  | { ok: false; reason: "invalid_code" | "too_many_attempts" };

function hashCode(secret: Buffer, email: string, code: string): Buffer {
  return createHmac("sha256", secret).update(`${email}:${code}`).digest();
}

export function loadAuthSecret(value: string | undefined): Buffer {
  if (!value || value.length < 32) {
    throw new Error("AUTH_SECRET must be set to at least 32 random characters");
  }
  return Buffer.from(value, "utf8");
}

/**
 * Issues a 6-digit sign-in code for `email`, valid for CODE_TTL_MINUTES and
 * retiring any earlier code. The rate-limit check and the insert run under a
 * per-email lock so parallel requests cannot slip past the limit. The email is
 * sent only after the transaction commits.
 */
export async function requestLoginCode(
  pool: Pool,
  input: { email: string; ip: string | null },
  deps: { secret: Buffer; sender: LoginCodeSender; generateCode?: () => string },
): Promise<RequestCodeResult> {
  const parsed = emailSchema.safeParse(input.email);
  if (!parsed.success) return { ok: false, reason: "invalid_email" };
  const email = parsed.data;
  const ip = input.ip ? input.ip.slice(0, 64) : null;
  const code = deps.generateCode ? deps.generateCode() : String(randomInt(0, 1_000_000)).padStart(6, "0");

  const codeId = await withDbContext(pool, {}, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`login:${email}`]);
    const { rows: counts } = await client.query<{ by_email: number; by_ip: number; day_email: number; day_ip: number }>(
      `select
         count(*) filter (where email = $1 and created_at > now() - make_interval(mins => $3))::int as by_email,
         count(*) filter (where $2::text is not null and ip = $2 and created_at > now() - make_interval(mins => $3))::int as by_ip,
         count(*) filter (where email = $1)::int as day_email,
         count(*) filter (where $2::text is not null and ip = $2)::int as day_ip
       from login_codes
       where created_at > now() - interval '1 day'
         and (email = $1 or ($2::text is not null and ip = $2))`,
      [email, ip, RATE_WINDOW_MINUTES],
    );
    const c = counts[0];
    if (c.day_email >= MAX_CODES_PER_EMAIL_PER_DAY || c.day_ip >= MAX_CODES_PER_IP_PER_DAY) return "daily_limit";
    if (c.by_email >= MAX_CODES_PER_EMAIL || c.by_ip >= MAX_CODES_PER_IP) return "rate_limited";
    await client.query("update login_codes set consumed_at = now() where email = $1 and consumed_at is null", [email]);
    const { rows } = await client.query<{ id: string }>(
      `insert into login_codes (email, code_hash, expires_at, ip)
       values ($1, $2, now() + make_interval(mins => $3), $4)
       returning id`,
      [email, hashCode(deps.secret, email, code), CODE_TTL_MINUTES, ip],
    );
    return { id: rows[0].id };
  });
  if (codeId === "rate_limited" || codeId === "daily_limit") return { ok: false, reason: codeId };

  await deps.sender.send(email, code, `login-code/${codeId.id}`);
  return { ok: true, email };
}

/**
 * Checks a code. Each wrong guess counts against the code; after
 * MAX_ATTEMPTS_PER_CODE it is dead. A right code is consumed in the same
 * transaction (row lock), so it can be used only once even under concurrent
 * requests. On success the user is created if they did not exist.
 */
export async function verifyLoginCode(
  pool: Pool,
  input: { email: string; code: string },
  deps: { secret: Buffer },
): Promise<VerifyCodeResult> {
  const email = emailSchema.safeParse(input.email);
  const code = codeSchema.safeParse(input.code);
  if (!email.success || !code.success) return { ok: false, reason: "invalid_code" };

  return withDbContext(pool, {}, async (client): Promise<VerifyCodeResult> => {
    const { rows } = await client.query<{ id: string; code_hash: Buffer; attempts: number }>(
      `select id, code_hash, attempts from login_codes
       where email = $1 and consumed_at is null and expires_at > now()
       order by created_at desc
       limit 1
       for update`,
      [email.data],
    );
    const row = rows[0];
    if (!row) return { ok: false, reason: "invalid_code" };
    if (row.attempts >= MAX_ATTEMPTS_PER_CODE) return { ok: false, reason: "too_many_attempts" };

    const expected = hashCode(deps.secret, email.data, code.data);
    if (!timingSafeEqual(expected, row.code_hash)) {
      await client.query("update login_codes set attempts = attempts + 1 where id = $1", [row.id]);
      return { ok: false, reason: row.attempts + 1 >= MAX_ATTEMPTS_PER_CODE ? "too_many_attempts" : "invalid_code" };
    }
    await client.query("update login_codes set consumed_at = now() where id = $1", [row.id]);
    const { rows: user } = await client.query<{ id: string }>("select auth_upsert_user($1) as id", [email.data]);
    return { ok: true, userId: user[0].id, email: email.data };
  });
}
