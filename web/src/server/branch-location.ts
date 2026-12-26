import type { Pool } from "pg";
import { z } from "zod";
import { withDbContext } from "./db/tenant";
import { appUrl } from "./http";

// ---- Reading a Google Maps link ----

/** `fetch`, injected so tests never reach the network. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export const BAD_MAPS_LINK_MESSAGE =
  "هذا ليس رابط خرائط قوقل. الصق رابط «مشاركة» من خرائط قوقل، مثل https://maps.app.goo.gl/... أو رابطاً يبدأ بـ https://www.google.com/maps/";

const MAX_URL_LENGTH = 2048;
const MAX_HOPS = 5;
const HOP_TIMEOUT_MS = 5_000;
const GEOCODE_TIMEOUT_MS = 6_000;
const GEOCODE_MAX_BYTES = 65_536;
const MAX_PART_LENGTH = 120;

/** Short links carry nothing themselves: they redirect to the long link. */
function isShortHost(url: URL): boolean {
  if (url.hostname === "maps.app.goo.gl") return url.pathname.length > 1;
  return url.hostname === "goo.gl" && url.pathname.startsWith("/maps/") && url.pathname.length > 6;
}

function isLongHost(url: URL): boolean {
  const maps = url.pathname === "/maps" || url.pathname.startsWith("/maps/");
  // maps.google.com also takes a search at its root (`/?q=lat,lng`); no other path there is a map link.
  if (url.hostname === "maps.google.com") return maps || url.pathname === "/";
  return ["google.com", "www.google.com", "www.google.com.sa"].includes(url.hostname) && maps;
}

/**
 * The only addresses the server ever contacts or stores for a branch: https,
 * default port, no credentials, and one of Google Maps' own hosts. Anything
 * else (another host, an IP address, `google.com.evil.com`) is refused.
 */
function allowedMapsUrl(raw: string): URL | null {
  const text = raw.trim();
  if (text.length === 0 || text.length > MAX_URL_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  return isShortHost(url) || isLongHost(url) ? url : null;
}

const NUMBER = String.raw`-?\d{1,3}(?:\.\d+)?`;
const END = String.raw`(?![\d.])`;
const PIN = new RegExp(`!3d(${NUMBER})!4d(${NUMBER})${END}`);
const VIEW = new RegExp(`/@(${NUMBER}),(${NUMBER})${END}`);
const PAIR = new RegExp(`^\\s*(${NUMBER})\\s*,\\s*(${NUMBER})\\s*$`);

export type Coordinates = { latitude: string; longitude: string };

/** Six decimals is about 11 cm, and what numeric(9,6) keeps. */
function coordinates(latitude: string, longitude: string): Coordinates | null {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { latitude: lat.toFixed(6), longitude: lng.toFixed(6) };
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The place pin first (the place itself), then the map's centre, then a `lat,lng` search. */
function coordinatesIn(url: URL): Coordinates | null {
  const path = decoded(url.pathname);
  for (const pattern of [PIN, VIEW]) {
    const match = pattern.exec(path);
    const found = match && coordinates(match[1], match[2]);
    if (found) return found;
  }
  for (const key of ["q", "ll", "query"]) {
    const match = PAIR.exec(url.searchParams.get(key) ?? "");
    const found = match && coordinates(match[1], match[2]);
    if (found) return found;
  }
  return null;
}

/** One line of plain text: control characters and runs of whitespace become single spaces. */
function oneLine(value: string): string {
  return value.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
}

/** Text from a link or from OpenStreetMap, cut to the column's length. */
function cleanText(value: string): string {
  return oneLine(value).slice(0, MAX_PART_LENGTH).trim();
}

function placeNameIn(url: URL): string | null {
  const match = /^\/maps\/place\/([^/]+)/.exec(url.pathname);
  if (!match || match[1].startsWith("@") || match[1].startsWith("data=")) return null;
  let name: string;
  try {
    name = decodeURIComponent(match[1].replace(/\+/g, " "));
  } catch {
    return null;
  }
  return cleanText(name) || null;
}

export type MapsLink = {
  /** The link in normal form, safe to store and to put in an `href`. */
  url: string;
  latitude: string | null;
  longitude: string | null;
  /** The name Google Maps shows for the place, when the link carries it. */
  placeName: string | null;
  /** A short link: its coordinates are only known after following it. */
  short: boolean;
};

function describe(url: URL): MapsLink {
  const found = coordinatesIn(url);
  return {
    url: url.href,
    latitude: found?.latitude ?? null,
    longitude: found?.longitude ?? null,
    placeName: placeNameIn(url),
    short: isShortHost(url),
  };
}

/** Reads a Google Maps link without contacting anything. Null for any other link. */
export function parseGoogleMapsUrl(raw: string): MapsLink | null {
  const url = allowedMapsUrl(raw);
  return url ? describe(url) : null;
}

export type ResolveFailure =
  /** Not a Google Maps link. */
  | "bad_link"
  /** Google did not answer in time. */
  | "unreachable"
  /** The short link did not lead to a map. */
  | "unresolved"
  /** The short link led outside Google Maps; that address was not contacted. */
  | "outside_allowlist"
  | "too_many_redirects";

export type ResolvedLink =
  | { ok: true; latitude: string | null; longitude: string | null; placeName: string | null }
  | { ok: false; reason: ResolveFailure };

/**
 * Finds the coordinates behind a Google Maps link. A long link is read as it
 * is. A short link is followed one redirect at a time, and every address is
 * checked against the Google Maps hosts BEFORE it is contacted, so a redirect
 * can never send the server anywhere else (no SSRF). Response bodies are never
 * read. `ok` with null coordinates means the link is fine but carries none.
 */
export async function resolveGoogleMapsLink(raw: string, fetcher: Fetcher = fetch): Promise<ResolvedLink> {
  let current = allowedMapsUrl(raw);
  if (!current) return { ok: false, reason: "bad_link" };
  let link = describe(current);
  if (!link.short) return { ok: true, latitude: link.latitude, longitude: link.longitude, placeName: link.placeName };

  for (let hop = 0; hop < MAX_HOPS; hop++) {
    let response: Response;
    try {
      response = await fetcher(current.href, { redirect: "manual", signal: AbortSignal.timeout(HOP_TIMEOUT_MS) });
      await response.body?.cancel();
    } catch {
      return { ok: false, reason: "unreachable" };
    }
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (!location) {
      // The chain ended: on a map page without coordinates, or on something that is not a map.
      return link.short ? { ok: false, reason: "unresolved" } : { ok: true, latitude: null, longitude: null, placeName: link.placeName };
    }
    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      return { ok: false, reason: "unresolved" };
    }
    // Google's cookie consent page (visitors from Europe): the map link is in `continue`; the page itself is not opened.
    const consent = next.protocol === "https:" && next.hostname === "consent.google.com";
    const target = allowedMapsUrl(consent ? (next.searchParams.get("continue") ?? "") : next.href);
    if (!target) return { ok: false, reason: consent ? "unresolved" : "outside_allowlist" };
    current = target;
    link = describe(current);
    if (link.latitude !== null || consent) {
      return { ok: true, latitude: link.latitude, longitude: link.longitude, placeName: link.placeName };
    }
  }
  return { ok: false, reason: "too_many_redirects" };
}

// ---- From coordinates to an address (OpenStreetMap) ----

export type Address = { street: string | null; district: string | null; city: string | null };

const noAddress = (): Address => ({ street: null, district: null, city: null });

const part = z.string().optional();
const nominatimSchema = z.object({
  address: z.object({
    road: part,
    suburb: part,
    neighbourhood: part,
    quarter: part,
    city_district: part,
    city: part,
    town: part,
    village: part,
    municipality: part,
  }),
});

function firstOf(...values: (string | undefined)[]): string | null {
  for (const value of values) {
    const text = value ? cleanText(value) : "";
    if (text) return text;
  }
  return null;
}

async function readCapped(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Asks OpenStreetMap (Nominatim) for the Arabic address at a point. Only the
 * two coordinates are sent, with a User-Agent naming this site as Nominatim's
 * usage policy asks. Any failure gives an empty address: the owner types it.
 */
export async function reverseGeocode(latitude: string, longitude: string, fetcher: Fetcher = fetch): Promise<Address> {
  try {
    const point = coordinates(latitude, longitude);
    if (!point) return noAddress();
    const query = new URLSearchParams({
      format: "jsonv2",
      addressdetails: "1",
      zoom: "18",
      "accept-language": "ar",
      lat: point.latitude,
      lon: point.longitude,
    });
    const response = await fetcher(`https://nominatim.openstreetmap.org/reverse?${query}`, {
      redirect: "manual",
      signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
      headers: { accept: "application/json", "user-agent": `branch-address-lookup/1.0 (+${appUrl()})` },
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      return noAddress();
    }
    const text = await readCapped(response, GEOCODE_MAX_BYTES);
    const parsed = text === null ? null : nominatimSchema.safeParse(JSON.parse(text));
    if (!parsed?.success) return noAddress();
    const a = parsed.data.address;
    return {
      street: firstOf(a.road),
      district: firstOf(a.suburb, a.neighbourhood, a.quarter, a.city_district),
      city: firstOf(a.city, a.town, a.village, a.municipality),
    };
  } catch {
    return noAddress();
  }
}

export type LocationSuggestion = Address & {
  mapsUrl: string;
  latitude: string | null;
  longitude: string | null;
  placeName: string | null;
};

export type LookupResult = { ok: true; suggestion: LocationSuggestion } | { ok: false; reason: ResolveFailure };

/**
 * What the owner's link says about the branch: its coordinates and a suggested
 * address to review. It contacts Google and OpenStreetMap and touches no
 * database at all, so no transaction is ever open during those calls.
 */
export async function lookupBranchLocation(raw: string, fetcher: Fetcher = fetch): Promise<LookupResult> {
  const link = parseGoogleMapsUrl(raw);
  if (!link) return { ok: false, reason: "bad_link" };
  const resolved = await resolveGoogleMapsLink(link.url, fetcher);
  if (!resolved.ok) return resolved;
  const address =
    resolved.latitude !== null && resolved.longitude !== null
      ? await reverseGeocode(resolved.latitude, resolved.longitude, fetcher)
      : noAddress();
  return {
    ok: true,
    suggestion: { mapsUrl: link.url, latitude: resolved.latitude, longitude: resolved.longitude, placeName: resolved.placeName, ...address },
  };
}

// ---- Saving and reading a branch's location ----

export type BranchLocation = Address & { mapsUrl: string | null; latitude: string | null; longitude: string | null };

/** What the form sends: every field is text, empty when not filled. */
export type BranchLocationInput = {
  mapsUrl?: string | null;
  latitude?: string | null;
  longitude?: string | null;
  street?: string | null;
  district?: string | null;
  city?: string | null;
};

type CheckedLocation = { ok: true; location: BranchLocation } | { ok: false; message: string };

const COORDINATE = /^-?\d{1,3}(\.\d{1,15})?$/;

/** Checks a location before it is saved; an empty field clears that part. */
export function checkBranchLocation(input: BranchLocationInput): CheckedLocation {
  const address: Address = noAddress();
  for (const [key, label] of [["street", "الشارع"], ["district", "الحي"], ["city", "المدينة"]] as const) {
    const value = oneLine(input[key] ?? "");
    if (value.length > MAX_PART_LENGTH) return { ok: false, message: `${label} أطول من ${MAX_PART_LENGTH} حرفاً` };
    address[key] = value || null;
  }
  const rawUrl = (input.mapsUrl ?? "").trim();
  if (!rawUrl) return { ok: true, location: { mapsUrl: null, latitude: null, longitude: null, ...address } };
  const link = parseGoogleMapsUrl(rawUrl);
  if (!link) return { ok: false, message: BAD_MAPS_LINK_MESSAGE };

  // A long link's own coordinates win over whatever the form carries.
  let point: Coordinates | null = link.latitude !== null && link.longitude !== null ? { latitude: link.latitude, longitude: link.longitude } : null;
  const latitude = (input.latitude ?? "").trim();
  const longitude = (input.longitude ?? "").trim();
  if (!point && (latitude || longitude)) {
    point = COORDINATE.test(latitude) && COORDINATE.test(longitude) ? coordinates(latitude, longitude) : null;
    if (!point) return { ok: false, message: "إحداثيات الموقع غير صحيحة. اضغط «اجلب العنوان من الرابط» من جديد." };
  }
  return { ok: true, location: { mapsUrl: link.url, latitude: point?.latitude ?? null, longitude: point?.longitude ?? null, ...address } };
}

export type SetBranchLocationResult = { ok: true } | { ok: false; reason: "invalid"; message: string } | { ok: false; reason: "not_found" };

/**
 * Saves a branch's map link, coordinates and address. `establishmentId` comes
 * from the session; `branchId` may come from the browser, because row level
 * security only lets the update touch a branch of that establishment.
 */
export async function setBranchLocation(
  pool: Pool,
  establishmentId: string,
  branchId: string,
  input: BranchLocationInput,
): Promise<SetBranchLocationResult> {
  if (!z.uuid().safeParse(branchId).success) return { ok: false, reason: "not_found" };
  const checked = checkBranchLocation(input);
  if (!checked.ok) return { ok: false, reason: "invalid", message: checked.message };
  const l = checked.location;
  return withDbContext(pool, { establishmentId }, async (client): Promise<SetBranchLocationResult> => {
    const res = await client.query(
      `update branches set maps_url = $2, latitude = $3::numeric, longitude = $4::numeric, street = $5, district = $6, city = $7
       where id = $1`,
      [branchId, l.mapsUrl, l.latitude, l.longitude, l.street, l.district, l.city],
    );
    return res.rowCount === 1 ? { ok: true } : { ok: false, reason: "not_found" };
  });
}

type LocationRow = {
  id: string;
  maps_url: string | null;
  latitude: string | null;
  longitude: string | null;
  street: string | null;
  district: string | null;
  city: string | null;
};

/** Every branch's location, for the owner's dashboard. */
export async function listBranchLocations(pool: Pool, establishmentId: string): Promise<(BranchLocation & { id: string })[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<LocationRow>(
      "select id, maps_url, latitude::text, longitude::text, street, district, city from branches order by created_at",
    );
    return rows.map((r) => ({
      id: r.id,
      mapsUrl: r.maps_url,
      latitude: r.latitude,
      longitude: r.longitude,
      street: r.street,
      district: r.district,
      city: r.city,
    }));
  });
}

/** «الشارع، الحي، المدينة» from the parts that are filled, or null when none is. */
export function branchAddress(parts: Address): string | null {
  return [parts.street, parts.district, parts.city].filter(Boolean).join("، ") || null;
}

/** Each lookup contacts Google Maps and OpenStreetMap; a shop needs a handful, ever. */
export const MAX_LOCATION_LOOKUPS_PER_DAY = 30;

/**
 * Counts one address lookup for the establishment today and says whether it is
 * within the daily limit. One statement, so lookups pressed together cannot
 * pass the limit; call it BEFORE contacting anything.
 */
export async function countLocationLookup(pool: Pool, establishmentId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query(
      `update establishments
       set location_lookups = case when location_lookups_day = current_date then location_lookups + 1 else 1 end,
           location_lookups_day = current_date
       where id = $1 and (location_lookups_day is distinct from current_date or location_lookups < $2)`,
      [establishmentId, MAX_LOCATION_LOOKUPS_PER_DAY],
    );
    return res.rowCount === 1;
  });
}

export type PublicBranch = {
  id: string;
  name: string;
  street: string | null;
  district: string | null;
  city: string | null;
  mapsUrl: string | null;
};

/** An establishment's branches for its customer pages, read with only the public slug set. */
export async function listPublicBranches(pool: Pool, slug: string): Promise<PublicBranch[]> {
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return [];
  return withDbContext(pool, { publicSlug: slug }, async (client) => {
    const { rows } = await client.query<{ id: string; name: string; street: string | null; district: string | null; city: string | null; maps_url: string | null }>(
      `select b.id, b.name, b.street, b.district, b.city, b.maps_url
       from branches b join establishments e on e.id = b.establishment_id
       where e.slug = $1 and b.closed_at is null order by b.created_at limit 50`,
      [slug],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, street: r.street, district: r.district, city: r.city, mapsUrl: r.maps_url }));
  });
}
