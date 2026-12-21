import type { Pool } from "pg";
import { z } from "zod";
import { MENU_LAYOUTS, MENU_THEMES, isMenuLayout, isMenuTheme, type MenuStyle } from "../lib/menu-style";
import { withDbContext } from "./db/tenant";
import { detectImageType, type ImageMediaType } from "./menu-import";

/** Logos are small raster images; the browser shrinks them before upload. */
export const MAX_LOGO_BYTES = 300_000;
/** Buttons put white text on the brand colour; WCAG AA for normal text. */
export const MIN_CONTRAST_WITH_WHITE = 4.5;

function channel(hex: string): number {
  const c = parseInt(hex, 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG contrast ratio of white text on a #rrggbb colour. */
export function contrastWithWhite(color: string): number {
  const l = 0.2126 * channel(color.slice(1, 3)) + 0.7152 * channel(color.slice(3, 5)) + 0.0722 * channel(color.slice(5, 7));
  return 1.05 / (l + 0.05);
}

export const brandColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "اختر لوناً بصيغة #RRGGBB")
  .transform((v) => v.toLowerCase())
  .refine((v) => contrastWithWhite(v) >= MIN_CONTRAST_WITH_WHITE, "اللون فاتح جداً: النص الأبيض عليه لا يُقرأ. اختر لوناً أغمق.");

export type Branding = { brandColor: string | null; logoVersion: number | null; tagline: string | null; menuStyle: MenuStyle };

export const menuStyleSchema = z.object({ layout: z.enum(MENU_LAYOUTS), theme: z.enum(MENU_THEMES) });

/** The line under the shop's name on its customer pages. Plain text, one line. */
export const taglineSchema = z
  .string()
  .transform((v) => v.replace(/\s+/g, " ").trim())
  .pipe(z.string().max(120, "العبارة طويلة: حتى 120 حرفاً"));

async function readBranding(client: import("pg").PoolClient, establishmentId: string): Promise<Branding> {
  const { rows } = await client.query<{ brand_color: string | null; logo_version: string | null; tagline: string | null; menu_layout: string; menu_theme: string }>(
    `select e.brand_color, e.tagline, e.menu_layout, e.menu_theme, (extract(epoch from l.updated_at) * 1000)::bigint::text as logo_version
     from establishments e left join establishment_logos l on l.establishment_id = e.id
     where e.id = $1`,
    [establishmentId],
  );
  const r = rows[0];
  return {
    brandColor: r?.brand_color ?? null,
    logoVersion: r?.logo_version ? Number(r.logo_version) : null,
    tagline: r?.tagline ?? null,
    menuStyle: {
      layout: isMenuLayout(r?.menu_layout) ? r.menu_layout : "cards",
      theme: isMenuTheme(r?.menu_theme) ? r.menu_theme : "light",
    },
  };
}

export function getBranding(pool: Pool, establishmentId: string): Promise<Branding> {
  return withDbContext(pool, { establishmentId }, (client) => readBranding(client, establishmentId));
}

/** Branding for a public page, read with only the public slug set (row level security limits it to that shop). */
export async function getPublicBranding(pool: Pool, slug: string): Promise<Branding | null> {
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return null;
  return withDbContext(pool, { publicSlug: slug }, async (client) => {
    const { rows } = await client.query<{ id: string }>("select id from establishments where slug = $1", [slug]);
    return rows[0] ? readBranding(client, rows[0].id) : null;
  });
}

export async function setBrandColor(pool: Pool, establishmentId: string, color: string | null): Promise<void> {
  if (color !== null) brandColorSchema.parse(color);
  await withDbContext(pool, { establishmentId }, (client) =>
    client.query("update establishments set brand_color = $2 where id = $1", [establishmentId, color]),
  );
}

/** Sets the tagline; an empty one clears it. */
export async function setTagline(pool: Pool, establishmentId: string, tagline: string): Promise<void> {
  const value = taglineSchema.parse(tagline);
  await withDbContext(pool, { establishmentId }, (client) =>
    client.query("update establishments set tagline = $2 where id = $1", [establishmentId, value === "" ? null : value]),
  );
}

/** Sets how the menu page looks. */
export async function setMenuStyle(pool: Pool, establishmentId: string, style: MenuStyle): Promise<void> {
  const value = menuStyleSchema.parse(style);
  await withDbContext(pool, { establishmentId }, (client) =>
    client.query("update establishments set menu_layout = $2, menu_theme = $3 where id = $1", [establishmentId, value.layout, value.theme]),
  );
}

export type SetLogoResult = { ok: true } | { ok: false; reason: "too_big" | "not_an_image" };

/** Stores the logo after checking its real type from its bytes (PNG, JPEG or WebP only) and its size. */
export async function setLogo(pool: Pool, establishmentId: string, data: Buffer): Promise<SetLogoResult> {
  if (data.length === 0 || data.length > MAX_LOGO_BYTES) return { ok: false, reason: "too_big" };
  const mediaType = detectImageType(data);
  if (!mediaType) return { ok: false, reason: "not_an_image" };
  await withDbContext(pool, { establishmentId }, (client) =>
    client.query(
      `insert into establishment_logos (establishment_id, media_type, data) values ($1, $2, $3)
       on conflict (establishment_id) do update set media_type = excluded.media_type, data = excluded.data, updated_at = now()`,
      [establishmentId, mediaType, data],
    ),
  );
  return { ok: true };
}

export async function removeLogo(pool: Pool, establishmentId: string): Promise<void> {
  await withDbContext(pool, { establishmentId }, (client) =>
    client.query("delete from establishment_logos where establishment_id = $1", [establishmentId]),
  );
}

/** The logo bytes for the public logo route. */
export async function getPublicLogo(pool: Pool, slug: string): Promise<{ data: Buffer; mediaType: ImageMediaType } | null> {
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return null;
  return withDbContext(pool, { publicSlug: slug }, async (client) => {
    const { rows } = await client.query<{ data: Buffer; media_type: ImageMediaType }>(
      `select l.data, l.media_type from establishment_logos l
       join establishments e on e.id = l.establishment_id where e.slug = $1`,
      [slug],
    );
    return rows[0] ? { data: rows[0].data, mediaType: rows[0].media_type } : null;
  });
}

/** Inline style for a customer page: the brand colour, or nothing (the default teal stays). */
export function brandStyle(branding: Pick<Branding, "brandColor"> | null): Record<string, string> | undefined {
  const color = branding?.brandColor;
  if (!color || !/^#[0-9a-f]{6}$/.test(color)) return undefined;
  return { "--color-brand": color, "--color-brand-dark": `color-mix(in srgb, ${color} 85%, black)` };
}
