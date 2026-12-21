import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import {
  MAX_LOGO_BYTES,
  brandColorSchema,
  brandStyle,
  contrastWithWhite,
  getBranding,
  getPublicBranding,
  getPublicLogo,
  removeLogo,
  setBrandColor,
  setLogo,
  setMenuStyle,
  setTagline,
} from "./branding";
import { withTenant } from "./db/tenant";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 4, 5]);

let app: Pool;

async function shop() {
  const id = randomUUID();
  const slug = `brand-${id.slice(0, 8)}`;
  await withTenant(app, id, (c) => c.query("insert into establishments (id, name, slug) values ($1, 'متجر', $2)", [id, slug]));
  return { id, slug };
}

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 3 });
});

afterAll(async () => {
  await app.end();
});

describe("brand colour", () => {
  it("measures contrast like WCAG and accepts only colours white text can sit on", () => {
    expect(contrastWithWhite("#000000")).toBeCloseTo(21, 5);
    expect(contrastWithWhite("#ffffff")).toBeCloseTo(1, 5);
    expect(contrastWithWhite("#0f766e")).toBeGreaterThan(4.5); // the default teal
    expect(brandColorSchema.safeParse("#0F766E").data).toBe("#0f766e");
    expect(brandColorSchema.safeParse("#ffeb3b").success).toBe(false); // yellow: too light for white text
    for (const bad of ["red", "#fff", "#0f766e;color:red", "url(x)", "#12345g", ""]) {
      expect(brandColorSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("saves, reads back, resets, and only ever produces a safe inline style", async () => {
    const s = await shop();
    await setBrandColor(app, s.id, "#7c2d12");
    expect(await getBranding(app, s.id)).toEqual({ brandColor: "#7c2d12", logoVersion: null, tagline: null, menuStyle: { layout: "cards", theme: "light" } });
    expect(brandStyle({ brandColor: "#7c2d12" })).toEqual({
      "--color-brand": "#7c2d12",
      "--color-brand-dark": "color-mix(in srgb, #7c2d12 85%, black)",
    });
    expect(brandStyle({ brandColor: "#7c2d12;x:y" })).toBeUndefined();
    await expect(setBrandColor(app, s.id, "#ffff00")).rejects.toThrow();
    await setBrandColor(app, s.id, null);
    expect((await getBranding(app, s.id)).brandColor).toBeNull();
  });

  it("the database refuses anything but lowercase #rrggbb", async () => {
    const s = await shop();
    await expect(
      withTenant(app, s.id, (c) => c.query("update establishments set brand_color = 'red' where id = $1", [s.id])),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("logo", () => {
  it("stores PNG, JPEG or WebP by their real bytes, refuses anything else, and replaces on upload", async () => {
    const s = await shop();
    expect(await setLogo(app, s.id, Buffer.from("<svg onload=alert(1)>"))).toEqual({ ok: false, reason: "not_an_image" });
    expect(await setLogo(app, s.id, Buffer.from("GIF89a....."))).toEqual({ ok: false, reason: "not_an_image" });
    expect(await setLogo(app, s.id, Buffer.alloc(MAX_LOGO_BYTES + 1, 0xff))).toEqual({ ok: false, reason: "too_big" });
    expect(await setLogo(app, s.id, Buffer.alloc(0))).toEqual({ ok: false, reason: "too_big" });

    expect(await setLogo(app, s.id, PNG)).toEqual({ ok: true });
    const first = await getBranding(app, s.id);
    expect(first.logoVersion).toEqual(expect.any(Number));
    expect(await getPublicLogo(app, s.slug)).toEqual({ data: PNG, mediaType: "image/png" });

    expect(await setLogo(app, s.id, JPEG)).toEqual({ ok: true });
    expect(await getPublicLogo(app, s.slug)).toEqual({ data: JPEG, mediaType: "image/jpeg" });

    await removeLogo(app, s.id);
    expect(await getPublicLogo(app, s.slug)).toBeNull();
    expect((await getBranding(app, s.id)).logoVersion).toBeNull();
  });

  it("each shop sees and changes only its own logo; public pages can read but not write", async () => {
    const a = await shop();
    const b = await shop();
    await setLogo(app, a.id, PNG);
    await setBrandColor(app, a.id, "#1e3a8a");

    expect(await getPublicLogo(app, b.slug)).toBeNull();
    expect(await getPublicBranding(app, a.slug)).toMatchObject({ brandColor: "#1e3a8a", logoVersion: expect.any(Number) });
    expect(await getPublicBranding(app, "no-such-shop")).toBeNull();
    expect(await getPublicBranding(app, "../x")).toBeNull();

    // Shop B's context cannot see or delete shop A's logo.
    const seen = await withTenant(app, b.id, (c) => c.query("select 1 from establishment_logos"));
    expect(seen.rowCount).toBe(0);
    await removeLogo(app, b.id);
    expect(await getPublicLogo(app, a.slug)).not.toBeNull();

    // With only the public slug set, reading works and writing does nothing.
    const client = await app.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.public_slug', $1, true)", [a.slug]);
      const read = await client.query("select 1 from establishment_logos");
      const write = await client.query("delete from establishment_logos").then((r) => r.rowCount);
      await client.query("rollback");
      expect([read.rowCount, write]).toEqual([1, 0]);
    } finally {
      client.release();
    }
  });
});

describe("menu style", () => {
  it("starts as light cards, saves a layout and a look, and public pages read it", async () => {
    const s = await shop();
    expect((await getBranding(app, s.id)).menuStyle).toEqual({ layout: "cards", theme: "light" });
    await setMenuStyle(app, s.id, { layout: "photos", theme: "dark" });
    expect((await getBranding(app, s.id)).menuStyle).toEqual({ layout: "photos", theme: "dark" });
    expect((await getPublicBranding(app, s.slug))?.menuStyle).toEqual({ layout: "photos", theme: "dark" });
  });

  it("refuses a style that is not on the list, in code and in the database", async () => {
    const s = await shop();
    await expect(setMenuStyle(app, s.id, { layout: "mosaic" as never, theme: "light" })).rejects.toThrow();
    await expect(setMenuStyle(app, s.id, { layout: "list", theme: "neon" as never })).rejects.toThrow();
    await expect(withTenant(app, s.id, (c) => c.query("update establishments set menu_layout = 'mosaic' where id = $1", [s.id]))).rejects.toThrow(/check/);
    expect((await getBranding(app, s.id)).menuStyle).toEqual({ layout: "cards", theme: "light" });
  });

  it("changes only the shop it is called for", async () => {
    const a = await shop();
    const b = await shop();
    await setMenuStyle(app, a.id, { layout: "list", theme: "dark" });
    expect((await getBranding(app, b.id)).menuStyle).toEqual({ layout: "cards", theme: "light" });
    // One shop's session cannot restyle another: row level security hides the other shop's row.
    await withTenant(app, a.id, (c) => c.query("update establishments set menu_layout = 'photos' where id = $1", [b.id]));
    expect((await getBranding(app, b.id)).menuStyle).toEqual({ layout: "cards", theme: "light" });
  });
});

describe("tagline", () => {
  it("saves one tidy line, clears when empty, and public pages read it", async () => {
    const s = await shop();
    await setTagline(app, s.id, "  قهوة   مختصة\nتُحمَّص كل صباح  ");
    expect((await getBranding(app, s.id)).tagline).toBe("قهوة مختصة تُحمَّص كل صباح");
    expect((await getPublicBranding(app, s.slug))?.tagline).toBe("قهوة مختصة تُحمَّص كل صباح");
    await setTagline(app, s.id, "   ");
    expect((await getBranding(app, s.id)).tagline).toBeNull();
  });

  it("refuses a line over 120 characters, in code and in the database", async () => {
    const s = await shop();
    await expect(setTagline(app, s.id, "ط".repeat(121))).rejects.toThrow();
    await expect(withTenant(app, s.id, (c) => c.query("update establishments set tagline = $2 where id = $1", [s.id, "ط".repeat(121)]))).rejects.toThrow(/check/);
    await expect(withTenant(app, s.id, (c) => c.query("update establishments set tagline = '   ' where id = $1", [s.id]))).rejects.toThrow(/check/);
    await setTagline(app, s.id, "ط".repeat(120));
    expect((await getBranding(app, s.id)).tagline).toHaveLength(120);
  });
});
