import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createEstablishment } from "../establishments";
import {
  MAX_ATTEMPTS_PER_CODE,
  MAX_CODES_PER_EMAIL_PER_DAY,
  requestLoginCode,
  verifyLoginCode,
  type LoginCodeSender,
} from "./login-codes";
import { createSession, deleteSession, resolveSession, setActiveEstablishment } from "./sessions";

const secret = Buffer.from("test-secret-test-secret-test-secret-1234", "utf8");

class RecordingSender implements LoginCodeSender {
  sent: { email: string; code: string; key: string }[] = [];
  async send(email: string, code: string, key: string): Promise<void> {
    this.sent.push({ email, code, key });
  }
  last(): string {
    const item = this.sent.at(-1);
    if (!item) throw new Error("no code was sent");
    return item.code;
  }
}

let app: Pool;
let owner: Client;
let counter = 0;
const uniqueEmail = () => `user${Date.now()}${counter++}@example.com`;

async function signIn(email: string): Promise<string> {
  const sender = new RecordingSender();
  const requested = await requestLoginCode(app, { email, ip: null }, { secret, sender });
  expect(requested.ok).toBe(true);
  const verified = await verifyLoginCode(app, { email, code: sender.last() }, { secret });
  if (!verified.ok) throw new Error(`sign-in failed: ${verified.reason}`);
  return verified.userId;
}

beforeAll(async () => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 5 });
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("sign-in codes", () => {
  it("signs in with the right code and creates the user once", async () => {
    const email = uniqueEmail();
    const first = await signIn(email);
    const second = await signIn(email.toUpperCase());
    expect(second).toBe(first);
  });

  it("stores only a hash of the code", async () => {
    const email = uniqueEmail();
    const sender = new RecordingSender();
    await requestLoginCode(app, { email, ip: null }, { secret, sender });
    const { rows } = await owner.query<{ code_hash: Buffer }>("select code_hash from login_codes where email = $1", [email]);
    expect(rows[0].code_hash.toString("utf8")).not.toContain(sender.last());
    expect(rows[0].code_hash).toHaveLength(32);
  });

  it("accepts a code only once", async () => {
    const email = uniqueEmail();
    const sender = new RecordingSender();
    await requestLoginCode(app, { email, ip: null }, { secret, sender });
    const code = sender.last();
    expect((await verifyLoginCode(app, { email, code }, { secret })).ok).toBe(true);
    expect(await verifyLoginCode(app, { email, code }, { secret })).toEqual({ ok: false, reason: "invalid_code" });
  });

  it("lets only one of two simultaneous uses of the same code succeed", async () => {
    const email = uniqueEmail();
    const sender = new RecordingSender();
    await requestLoginCode(app, { email, ip: null }, { secret, sender });
    const code = sender.last();
    const results = await Promise.all([
      verifyLoginCode(app, { email, code }, { secret }),
      verifyLoginCode(app, { email, code }, { secret }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("locks a code after too many wrong guesses, even if the right one follows", async () => {
    const email = uniqueEmail();
    const sender = new RecordingSender();
    await requestLoginCode(app, { email, ip: null }, { secret, sender, generateCode: () => "123456" });
    for (let i = 0; i < MAX_ATTEMPTS_PER_CODE; i++) {
      expect((await verifyLoginCode(app, { email, code: "000000" }, { secret })).ok).toBe(false);
    }
    expect(await verifyLoginCode(app, { email, code: "123456" }, { secret })).toEqual({
      ok: false,
      reason: "too_many_attempts",
    });
  });

  it("rejects an expired code", async () => {
    const email = uniqueEmail();
    const sender = new RecordingSender();
    await requestLoginCode(app, { email, ip: null }, { secret, sender });
    await owner.query("update login_codes set expires_at = now() - interval '1 second' where email = $1", [email]);
    expect((await verifyLoginCode(app, { email, code: sender.last() }, { secret })).ok).toBe(false);
  });

  it("retires the previous code when a new one is requested", async () => {
    const email = uniqueEmail();
    const sender = new RecordingSender();
    await requestLoginCode(app, { email, ip: null }, { secret, sender, generateCode: () => "111111" });
    await requestLoginCode(app, { email, ip: null }, { secret, sender, generateCode: () => "222222" });
    expect((await verifyLoginCode(app, { email, code: "111111" }, { secret })).ok).toBe(false);
    expect((await verifyLoginCode(app, { email, code: "222222" }, { secret })).ok).toBe(true);
  });

  it("limits codes per email, also under parallel requests", async () => {
    const email = uniqueEmail();
    const sender = new RecordingSender();
    const results = await Promise.all(
      Array.from({ length: 6 }, () => requestLoginCode(app, { email, ip: null }, { secret, sender })),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(sender.sent).toHaveLength(3);
  });

  it("limits codes per IP address", async () => {
    const sender = new RecordingSender();
    const ip = `10.0.0.${counter++}`;
    const results = [];
    for (let i = 0; i < 11; i++) {
      results.push(await requestLoginCode(app, { email: uniqueEmail(), ip }, { secret, sender }));
    }
    expect(results.at(-1)).toEqual({ ok: false, reason: "rate_limited" });
  });

  it("accepts the code typed with Arabic-Indic digits", async () => {
    const email = uniqueEmail();
    const sender = new RecordingSender();
    await requestLoginCode(app, { email, ip: null }, { secret, sender });
    const arabic = sender.last().replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));
    const verified = await verifyLoginCode(app, { email, code: ` ${arabic} ` }, { secret });
    expect(verified.ok).toBe(true);
  });

  it("caps codes per email per day, counting only the last 24 hours", async () => {
    const email = uniqueEmail();
    // Earlier requests spread over the day, outside the 15-minute window.
    for (let i = 0; i < MAX_CODES_PER_EMAIL_PER_DAY; i++) {
      await owner.query(
        `insert into login_codes (email, code_hash, expires_at, created_at, consumed_at)
         values ($1, $2, now() - interval '1 hour', now() - make_interval(hours => $3), now())`,
        [email, Buffer.alloc(32), i + 1],
      );
    }
    const sender = new RecordingSender();
    expect(await requestLoginCode(app, { email, ip: null }, { secret, sender })).toEqual({ ok: false, reason: "daily_limit" });
    expect(sender.sent).toHaveLength(0);

    // Once the oldest request is more than a day old, a new code is allowed again.
    await owner.query(
      "update login_codes set created_at = now() - interval '25 hours' where email = $1 and created_at < now() - interval '9 hours'",
      [email],
    );
    expect((await requestLoginCode(app, { email, ip: null }, { secret, sender })).ok).toBe(true);
  });

  it("rejects a malformed email or code without touching the database", async () => {
    const sender = new RecordingSender();
    expect(await requestLoginCode(app, { email: "not-an-email", ip: null }, { secret, sender })).toEqual({
      ok: false,
      reason: "invalid_email",
    });
    expect(await verifyLoginCode(app, { email: uniqueEmail(), code: "12ab56" }, { secret })).toEqual({
      ok: false,
      reason: "invalid_code",
    });
    expect(sender.sent).toHaveLength(0);
  });

  it("still refuses direct user creation by the app role", async () => {
    const code = await app.query("insert into app_users (email) values ('direct@example.com')").catch((e) => e.code);
    expect(code).toBe("42501");
  });
});

describe("sessions and establishments", () => {
  it("resolves a session to the user and nothing else for an unknown token", async () => {
    const userId = await signIn(uniqueEmail());
    const { token } = await createSession(app, userId);
    const auth = await resolveSession(app, token);
    expect(auth?.userId).toBe(userId);
    expect(auth?.memberships).toEqual([]);
    expect(auth?.active).toBeNull();
    expect(await resolveSession(app, "x".repeat(43))).toBeNull();
    expect(await resolveSession(app, "short")).toBeNull();
    expect(await resolveSession(app, undefined)).toBeNull();
  });

  it("stores only a hash of the session token", async () => {
    const userId = await signIn(uniqueEmail());
    const { token } = await createSession(app, userId);
    const { rows } = await owner.query<{ n: number }>(
      "select count(*)::int as n from sessions where encode(token_hash, 'escape') like '%' || $1 || '%'",
      [token],
    );
    expect(rows[0].n).toBe(0);
  });

  it("rejects an expired session and a deleted one", async () => {
    const userId = await signIn(uniqueEmail());
    const expired = await createSession(app, userId);
    await owner.query("update sessions set expires_at = now() - interval '1 second' where user_id = $1", [userId]);
    expect(await resolveSession(app, expired.token)).toBeNull();

    const live = await createSession(app, userId);
    await deleteSession(app, live.token);
    expect(await resolveSession(app, live.token)).toBeNull();
  });

  it("creates an establishment with its first branch and makes the user its owner", async () => {
    const userId = await signIn(uniqueEmail());
    const slug = `shop-${counter++}-${Date.now()}`.slice(0, 40);
    const result = await createEstablishment(app, userId, { name: "مطعم", slug, branchName: "النهضة" });
    expect(result.ok).toBe(true);
    const { token } = await createSession(app, userId);
    const auth = await resolveSession(app, token);
    expect(auth?.active).toMatchObject({ establishmentName: "مطعم", establishmentSlug: slug, role: "owner", branchId: null });
  });

  it("reports a taken slug instead of failing", async () => {
    const a = await signIn(uniqueEmail());
    const b = await signIn(uniqueEmail());
    const slug = `taken-${counter++}-${Date.now()}`.slice(0, 40);
    expect((await createEstablishment(app, a, { name: "A", slug, branchName: "1" })).ok).toBe(true);
    expect(await createEstablishment(app, b, { name: "B", slug, branchName: "1" })).toEqual({
      ok: false,
      reason: "slug_taken",
    });
  });

  it("caps how many establishments one user can own", async () => {
    const userId = await signIn(uniqueEmail());
    const results = await Promise.all(
      Array.from({ length: 7 }, (_, i) =>
        createEstablishment(app, userId, {
          name: `S${i}`,
          slug: `cap-${counter++}-${i}-${Date.now()}`.slice(0, 40),
          branchName: "1",
        }),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(5);
  });

  it("shows a user only their own establishments and cannot switch to someone else's", async () => {
    const alice = await signIn(uniqueEmail());
    const bob = await signIn(uniqueEmail());
    const aliceShop = await createEstablishment(app, alice, {
      name: "Alice",
      slug: `alice-${counter++}-${Date.now()}`.slice(0, 40),
      branchName: "1",
    });
    const bobShop = await createEstablishment(app, bob, {
      name: "Bob",
      slug: `bob-${counter++}-${Date.now()}`.slice(0, 40),
      branchName: "1",
    });
    if (!aliceShop.ok || !bobShop.ok) throw new Error("setup failed");

    const { token } = await createSession(app, alice);
    const auth = await resolveSession(app, token);
    expect(auth?.memberships.map((m) => m.establishmentId)).toEqual([aliceShop.establishmentId]);
    expect(await setActiveEstablishment(app, token, bobShop.establishmentId)).toBe(false);
    expect(await setActiveEstablishment(app, token, aliceShop.establishmentId)).toBe(true);
  });
});
