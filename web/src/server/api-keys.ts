import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { enterTenant, isPgError, withDbContext } from "./db/tenant";

/** Requests allowed per key per minute (fixed one-minute windows). */
export const API_RATE_LIMIT_PER_MINUTE = 120;
/** How long an API Idempotency-Key is remembered. */
export const IDEMPOTENCY_TTL_HOURS = 24;
/** Active (not revoked) keys an establishment may hold. */
export const MAX_ACTIVE_API_KEYS = 20;

/**
 * Key format: `nd_live_AbC123_<43 base64url chars>` (or `nd_test_…`). The
 * first part is the prefix shown in the dashboard to tell keys apart; the
 * secret is 32 random bytes. Only the SHA-256 of the whole key is stored: the
 * key has 256 bits of entropy, so a fast hash is enough and the key cannot be
 * recovered from the database.
 */
const KEY_PATTERN = /^(nd_(?:live|test)_[A-Za-z0-9]{6})_[A-Za-z0-9_-]{43}$/;
const PREFIX_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

export type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  branchId: string | null;
  isTest: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
};

/** The caller behind a valid key. Everything here comes from the database row. */
export type ApiPrincipal = {
  keyId: string;
  establishmentId: string;
  /** null: the key may use every branch of the establishment. */
  branchId: string | null;
  isTest: boolean;
};

export const newApiKeySchema = z.object({
  name: z.string().trim().min(1, "اكتب اسماً للمفتاح").max(60),
  branchId: z.uuid().nullable(),
  isTest: z.boolean(),
});
export type NewApiKey = z.infer<typeof newApiKeySchema>;

const hashKey = (key: string) => createHash("sha256").update(key).digest();

function randomPrefixId(): string {
  const bytes = randomBytes(6);
  let out = "";
  for (const byte of bytes) out += PREFIX_ALPHABET[byte % PREFIX_ALPHABET.length];
  return out;
}

export type CreateApiKeyResult =
  | { ok: true; key: string; apiKey: ApiKey }
  | { ok: false; reason: "branch_not_found" | "too_many_keys" };

/** Creates a key and returns it in full exactly once; only its hash is kept. */
export async function createApiKey(pool: Pool, establishmentId: string, input: NewApiKey): Promise<CreateApiKeyResult> {
  const prefix = `nd_${input.isTest ? "test" : "live"}_${randomPrefixId()}`;
  const key = `${prefix}_${randomBytes(32).toString("base64url")}`;
  try {
    return await withDbContext(pool, { establishmentId }, async (client) => {
      // Serialise key creation per establishment so the count check holds.
      await client.query("select pg_advisory_xact_lock(hashtextextended('api_keys:' || $1, 0))", [establishmentId]);
      const { rows: count } = await client.query<{ n: number }>(
        "select count(*)::int as n from api_keys where revoked_at is null",
      );
      if (count[0].n >= MAX_ACTIVE_API_KEYS) return { ok: false, reason: "too_many_keys" } as const;
      const { rows } = await client.query<ApiKeyRow>(
        `insert into api_keys (establishment_id, branch_id, name, prefix, key_hash, is_test)
         values ($1, $2, $3, $4, $5, $6)
         returning id, name, prefix, branch_id, is_test, created_at, last_used_at`,
        [establishmentId, input.branchId, input.name, prefix, hashKey(key), input.isTest],
      );
      return { ok: true, key, apiKey: toApiKey(rows[0]) } as const;
    });
  } catch (error) {
    // The composite foreign key refuses a branch outside this establishment.
    if (isPgError(error, "23503")) return { ok: false, reason: "branch_not_found" };
    throw error;
  }
}

type ApiKeyRow = {
  id: string;
  name: string;
  prefix: string;
  branch_id: string | null;
  is_test: boolean;
  created_at: Date;
  last_used_at: Date | null;
};

function toApiKey(r: ApiKeyRow): ApiKey {
  return {
    id: r.id,
    name: r.name,
    prefix: r.prefix,
    branchId: r.branch_id,
    isTest: r.is_test,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
  };
}

export async function listApiKeys(pool: Pool, establishmentId: string): Promise<ApiKey[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<ApiKeyRow>(
      `select id, name, prefix, branch_id, is_test, created_at, last_used_at
       from api_keys where revoked_at is null order by created_at`,
    );
    return rows.map(toApiKey);
  });
}

export async function revokeApiKey(pool: Pool, establishmentId: string, keyId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query("update api_keys set revoked_at = now() where id = $1 and revoked_at is null", [keyId]);
    return res.rowCount === 1;
  });
}

export type AuthenticateResult =
  | { ok: false; reason: "unauthorized" }
  | { ok: false; reason: "rate_limited"; retryAfterSeconds: number; principal: ApiPrincipal }
  | { ok: true; principal: ApiPrincipal; remaining: number; resetSeconds: number };

/**
 * Resolves `Authorization: Bearer <key>` and counts the request against the
 * key's per-minute limit. Missing, malformed, unknown and revoked keys all give
 * the same "unauthorized" result, so a caller cannot tell them apart.
 *
 * Runs in its own short transaction: the rate counter's row lock is released
 * before the request does its work, so one key's requests are not serialised.
 */
export async function authenticateApiKey(pool: Pool, authorization: string | null): Promise<AuthenticateResult> {
  const match = /^Bearer ([^\s]+)$/.exec(authorization ?? "");
  const key = match?.[1];
  if (!key || !KEY_PATTERN.test(key)) return { ok: false, reason: "unauthorized" };
  const keyHash = hashKey(key);
  return withDbContext(pool, { lookup: { apiKeyHash: keyHash } }, async (client) => {
    const { rows } = await client.query<{ id: string; establishment_id: string; branch_id: string | null; is_test: boolean }>(
      "select id, establishment_id, branch_id, is_test from api_keys where key_hash = $1 and revoked_at is null",
      [keyHash],
    );
    const row = rows[0];
    if (!row) return { ok: false, reason: "unauthorized" } as const;
    await enterTenant(client, row.establishment_id);
    // A suspended shop, or one its owner is deleting, takes no orders from any side. Same answer as a bad key.
    const { rowCount: working } = await client.query("select 1 from establishments where id = $1 and suspended_at is null and deletion_requested_at is null", [row.establishment_id]);
    if (working !== 1) return { ok: false, reason: "unauthorized" } as const;
    const principal: ApiPrincipal = {
      keyId: row.id,
      establishmentId: row.establishment_id,
      branchId: row.branch_id,
      isTest: row.is_test,
    };
    const { rows: rate } = await client.query<{ requests: number; reset: number }>(
      `insert into api_rate as r (establishment_id, api_key_id, window_start, requests)
       values ($1, $2, date_trunc('minute', now()), 1)
       on conflict (api_key_id, window_start) do update set requests = r.requests + 1
       returning r.requests,
                 ceil(extract(epoch from date_trunc('minute', now()) + interval '1 minute' - now()))::int as reset`,
      [row.establishment_id, row.id],
    );
    const { requests, reset } = rate[0];
    const resetSeconds = Math.max(1, reset);
    if (requests > API_RATE_LIMIT_PER_MINUTE) {
      return { ok: false, reason: "rate_limited", retryAfterSeconds: resetSeconds, principal } as const;
    }
    // Recorded at most once a minute, to avoid a write per request.
    await client.query(
      `update api_keys set last_used_at = now()
       where id = $1 and (last_used_at is null or last_used_at < now() - interval '1 minute')`,
      [row.id],
    );
    return { ok: true, principal, remaining: API_RATE_LIMIT_PER_MINUTE - requests, resetSeconds } as const;
  });
}
