import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { withDbContext, withTenant } from "./db/tenant";
import { createTicket, getCustomerTicket, ticketInputSchema } from "./tickets";

vi.mock("server-only", () => ({}));

const {
  branchAddress,
  checkBranchLocation,
  countLocationLookup,
  MAX_LOCATION_LOOKUPS_PER_DAY,
  listBranchLocations,
  listPublicBranches,
  lookupBranchLocation,
  parseGoogleMapsUrl,
  resolveGoogleMapsLink,
  reverseGeocode,
  setBranchLocation,
} = await import("./branch-location");

// Shapes Google Maps really produces: the share link, and the long link it redirects to.
const SHORT = "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9?g_st=ic";
const LONG =
  "https://www.google.com/maps/place/%D9%85%D8%B7%D8%B9%D9%85+%D8%A7%D9%84%D8%A8%D9%8A%D9%83/@24.7135517,46.6752957,17z/data=!3m1!4b1!4m6!3m5!1s0x3e2f03890d489399:0xba974d1c98e79fd5!8m2!3d24.7112233!4d46.6744556!16s%2Fg%2F11b6gk1xyz?entry=ttu";
const NOMINATIM = "https://nominatim.openstreetmap.org/reverse";

const RIYADH = {
  place_id: 301234567,
  licence: "Data © OpenStreetMap contributors, ODbL 1.0. http://osm.org/copyright",
  osm_type: "way",
  osm_id: 123456789,
  lat: "24.7112233",
  lon: "46.6744556",
  category: "highway",
  type: "secondary",
  addresstype: "road",
  name: "شارع العليا",
  display_name: "شارع العليا, حي العليا, الرياض, منطقة الرياض, 12211, السعودية",
  address: {
    road: "شارع العليا",
    suburb: "حي العليا",
    city: "الرياض",
    state: "منطقة الرياض",
    postcode: "12211",
    country: "السعودية",
    country_code: "sa",
  },
};

type Call = { url: string; init: RequestInit };

/** A `fetch` that answers from a table and records every address it was asked for. */
function fakeFetch(answers: Record<string, () => Response>) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    const key = Object.keys(answers).find((k) => url === k || url.startsWith(`${k}?`));
    if (!key) throw new Error(`unexpected fetch: ${url}`);
    return answers[key]();
  };
  return { fetcher, calls };
}

const redirect = (location: string, status = 302) => () => new Response(null, { status, headers: { location } });
const json = (body: unknown, status = 200) => () => Response.json(body, { status });

describe("parseGoogleMapsUrl", () => {
  it("reads the place pin before the map centre, and the place name", () => {
    expect(parseGoogleMapsUrl(LONG)).toEqual({
      url: LONG,
      latitude: "24.711223",
      longitude: "46.674456",
      placeName: "مطعم البيك",
      short: false,
    });
  });

  it("reads every long link shape", () => {
    const shapes: [string, string, string][] = [
      ["https://www.google.com/maps/@24.7135517,46.6752957,15z", "24.713552", "46.675296"],
      ["https://www.google.com/maps/place/Al+Baik/@24.7135517,46.6752957,17z", "24.713552", "46.675296"],
      ["https://maps.google.com/?q=24.7136,46.6753", "24.713600", "46.675300"],
      ["https://maps.google.com/maps?ll=24.7136,46.6753&z=16", "24.713600", "46.675300"],
      ["https://www.google.com/maps?q=24.7136, 46.6753", "24.713600", "46.675300"],
      ["https://www.google.com/maps/search/?api=1&query=24.7136%2C46.6753", "24.713600", "46.675300"],
      ["https://google.com/maps?q=-33.8688,151.2093", "-33.868800", "151.209300"],
      ["https://www.google.com.sa/maps/place/X/@21.4225,39.8262,17z", "21.422500", "39.826200"],
      ["https://www.google.com/maps/place/X/data=%213m1%214b1%218m2%213d24.5%214d46.5", "24.500000", "46.500000"],
    ];
    for (const [url, latitude, longitude] of shapes) {
      expect(parseGoogleMapsUrl(url), url).toMatchObject({ latitude, longitude, short: false });
    }
    expect(parseGoogleMapsUrl("  https://www.google.com/maps/place/Caf%C3%A9+Bateel,+Olaya/@24.7,46.6,17z  ")?.placeName).toBe(
      "Café Bateel, Olaya",
    );
  });

  it("accepts short links, which carry no coordinates themselves", () => {
    for (const url of [SHORT, "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9", "https://goo.gl/maps/AbCdEfGh1234"]) {
      expect(parseGoogleMapsUrl(url), url).toEqual({ url, latitude: null, longitude: null, placeName: null, short: true });
    }
  });

  it("accepts a map link without coordinates, and ignores impossible ones", () => {
    expect(parseGoogleMapsUrl("https://www.google.com/maps/place/Al+Baik/data=!4m2!3m1!1s0x3e2f03890d489399:0xba974d1c98e79fd5")).toMatchObject({
      latitude: null,
      longitude: null,
      placeName: "Al Baik",
    });
    expect(parseGoogleMapsUrl("https://www.google.com/maps?q=Al+Baik+Riyadh")).toMatchObject({ latitude: null, longitude: null });
    expect(parseGoogleMapsUrl("https://www.google.com/maps/@124.7,46.6,15z")).toMatchObject({ latitude: null });
    expect(parseGoogleMapsUrl("https://www.google.com/maps?q=24.7,246.6")).toMatchObject({ longitude: null });
    // An impossible pin falls back to the map centre.
    expect(parseGoogleMapsUrl("https://www.google.com/maps/place/X/@24.7,46.6,17z/data=!3d99.1!4d46.6")).toMatchObject({
      latitude: "24.700000",
      longitude: "46.600000",
    });
    expect(parseGoogleMapsUrl("https://www.google.com/maps/place/%E0%A4%A/@24.7,46.6,17z")?.placeName).toBeNull();
  });

  it("refuses everything that is not an https Google Maps link", () => {
    const refused = [
      "",
      "not a link",
      "maps.app.goo.gl/AbCdEf",
      "http://maps.app.goo.gl/AbCdEfGhIjKlMnOp9",
      "http://www.google.com/maps/@24.7,46.6,15z",
      "ftp://www.google.com/maps",
      "javascript:alert(1)",
      "https://example.com/maps/@24.7,46.6,15z",
      "https://www.google.com.evil.com/maps/@24.7,46.6,15z",
      "https://evil.com/?https://www.google.com/maps",
      "https://maps.app.goo.gl.evil.com/AbCdEf",
      "https://xmaps.app.goo.gl/AbCdEf",
      "https://www.google.com@evil.com/maps",
      // maps.google.com is only a map link at its root or under /maps.
      "https://maps.google.com/url?q=https://evil.example",
      "https://maps.google.com/anything/else",
      "https://user:secret@www.google.com/maps/@24.7,46.6,15z",
      "https://user@maps.app.goo.gl/AbCdEf",
      "https://www.google.com:8443/maps/@24.7,46.6,15z",
      "https://142.250.185.78/maps/@24.7,46.6,15z",
      "https://127.0.0.1/maps",
      "https://[::1]/maps",
      "https://169.254.169.254/maps",
      "https://localhost/maps",
      "https://www.google.com./maps",
      "https://www.google.com/",
      "https://www.google.com/search?q=maps",
      "https://www.google.com/url?q=https://evil.com",
      "https://www.google.com/mapsfoo",
      "https://www.google.com.sa/search?q=24.7,46.6",
      "https://google.com/travel",
      "https://goo.gl/AbCdEf",
      "https://goo.gl/maps",
      "https://goo.gl/maps/",
      "https://maps.app.goo.gl/",
      "https://www.google.de/maps/@52.5,13.4,15z",
      "https://consent.google.com/m?continue=https://www.google.com/maps",
      `https://www.google.com/maps?q=${"a".repeat(2100)}`,
    ];
    for (const url of refused) expect(parseGoogleMapsUrl(url), url).toBeNull();
  });
});

describe("resolveGoogleMapsLink", () => {
  it("reads a long link without contacting anything", async () => {
    const { fetcher, calls } = fakeFetch({});
    expect(await resolveGoogleMapsLink(LONG, fetcher)).toEqual({
      ok: true,
      latitude: "24.711223",
      longitude: "46.674456",
      placeName: "مطعم البيك",
    });
    expect(await resolveGoogleMapsLink("https://www.google.com/maps/place/Al+Baik/data=!4m2!3m1!1s0x3e2f:0xba97", fetcher)).toEqual({
      ok: true,
      latitude: null,
      longitude: null,
      placeName: "Al Baik",
    });
    expect(await resolveGoogleMapsLink("https://evil.example/maps", fetcher)).toEqual({ ok: false, reason: "bad_link" });
    expect(calls).toEqual([]);
  });

  it("follows a short link to the long one by hand, with a timeout, without reading bodies", async () => {
    let bodyRead = false;
    let bodyCancelled = false;
    // Nothing is queued ahead of a read, so `pull` runs only if someone reads the body.
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          bodyRead = true;
          controller.enqueue(new TextEncoder().encode("<html>moved</html>"));
          controller.close();
        },
        cancel() {
          bodyCancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    const { fetcher, calls } = fakeFetch({
      "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9": () => new Response(body, { status: 302, headers: { location: LONG } }),
    });
    expect(await resolveGoogleMapsLink(SHORT, fetcher)).toEqual({
      ok: true,
      latitude: "24.711223",
      longitude: "46.674456",
      placeName: "مطعم البيك",
    });
    expect(calls.map((c) => c.url)).toEqual([SHORT]);
    expect(calls[0].init.redirect).toBe("manual");
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect({ bodyRead, bodyCancelled }).toEqual({ bodyRead: false, bodyCancelled: true });
  });

  it("follows a chain of short links and relative redirects within Google Maps", async () => {
    const { fetcher, calls } = fakeFetch({
      "https://goo.gl/maps/AbCdEfGh1234": redirect("https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9", 301),
      "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9": redirect("https://maps.google.com/maps?cid=13445566778899"),
      "https://maps.google.com/maps": redirect("/maps/place/Al+Baik/@24.7135517,46.6752957,17z"),
    });
    expect(await resolveGoogleMapsLink("https://goo.gl/maps/AbCdEfGh1234", fetcher)).toEqual({
      ok: true,
      latitude: "24.713552",
      longitude: "46.675296",
      placeName: "Al Baik",
    });
    expect(calls).toHaveLength(3);
  });

  it("refuses a redirect to a host outside Google Maps and never contacts it", async () => {
    for (const target of [
      "https://evil.example/maps/@24.7,46.6,15z",
      "http://169.254.169.254/latest/meta-data/",
      "http://localhost:5432/",
      "https://www.google.com.evil.example/maps/@24.7,46.6,15z",
      "http://www.google.com/maps/@24.7,46.6,15z",
      "https://www.google.com/url?q=https://evil.example",
      "//evil.example/maps",
    ]) {
      const { fetcher, calls } = fakeFetch({ "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9": redirect(target) });
      expect(await resolveGoogleMapsLink(SHORT, fetcher), target).toEqual({ ok: false, reason: "outside_allowlist" });
      expect(calls.map((c) => c.url)).toEqual([SHORT]);
    }
  });

  it("stops after five hops", async () => {
    const answers: Record<string, () => Response> = {};
    for (let i = 0; i < 10; i++) answers[`https://maps.app.goo.gl/hop${i}`] = redirect(`https://maps.app.goo.gl/hop${i + 1}`);
    const { fetcher, calls } = fakeFetch(answers);
    expect(await resolveGoogleMapsLink("https://maps.app.goo.gl/hop0", fetcher)).toEqual({ ok: false, reason: "too_many_redirects" });
    expect(calls.map((c) => c.url)).toEqual([0, 1, 2, 3, 4].map((i) => `https://maps.app.goo.gl/hop${i}`));
  });

  it("takes the map link from Google's consent page without opening that page", async () => {
    const consent = `https://consent.google.com/m?continue=${encodeURIComponent(LONG)}&gl=DE&m=0&pc=m&uxe=eomtm&cm=2&hl=en&src=1`;
    const { fetcher, calls } = fakeFetch({ "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9": redirect(consent) });
    expect(await resolveGoogleMapsLink(SHORT, fetcher)).toEqual({
      ok: true,
      latitude: "24.711223",
      longitude: "46.674456",
      placeName: "مطعم البيك",
    });
    expect(calls.map((c) => c.url)).toEqual([SHORT]);

    // A consent page whose `continue` is not a map is not trusted either.
    for (const bad of ["https://consent.google.com/m?continue=https%3A%2F%2Fevil.example%2Fmaps", "https://consent.google.com/m"]) {
      const other = fakeFetch({ "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9": redirect(bad) });
      expect(await resolveGoogleMapsLink(SHORT, other.fetcher)).toEqual({ ok: false, reason: "unresolved" });
      expect(other.calls).toHaveLength(1);
    }
  });

  it("reports a short link that leads nowhere, a slow answer, and a map without coordinates", async () => {
    const dead = fakeFetch({ "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9": () => new Response("<html>not found</html>", { status: 404 }) });
    expect(await resolveGoogleMapsLink(SHORT, dead.fetcher)).toEqual({ ok: false, reason: "unresolved" });

    const slow = async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    };
    expect(await resolveGoogleMapsLink(SHORT, slow)).toEqual({ ok: false, reason: "unreachable" });

    // The phone app's share link often leads to a place page with no coordinates in its address.
    const place = "https://www.google.com/maps/place/Al+Baik,+Olaya+St,+Riyadh/data=!4m2!3m1!1s0x3e2f03890d489399:0xba974d1c98e79fd5?utm_source=mapsshare";
    const bare = fakeFetch({
      "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9": redirect(place),
      "https://www.google.com/maps/place/Al+Baik,+Olaya+St,+Riyadh/data=!4m2!3m1!1s0x3e2f03890d489399:0xba974d1c98e79fd5": () =>
        new Response("<html>map</html>", { status: 200 }),
    });
    expect(await resolveGoogleMapsLink(SHORT, bare.fetcher)).toEqual({
      ok: true,
      latitude: null,
      longitude: null,
      placeName: "Al Baik, Olaya St, Riyadh",
    });
  });
});

describe("reverseGeocode", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("asks OpenStreetMap for the Arabic address with the two coordinates only, and maps the answer", async () => {
    vi.stubEnv("APP_URL", "https://app.example.com/");
    const { fetcher, calls } = fakeFetch({ [NOMINATIM]: json(RIYADH) });
    expect(await reverseGeocode("24.711223", "46.674456", fetcher)).toEqual({ street: "شارع العليا", district: "حي العليا", city: "الرياض" });

    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe(NOMINATIM);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      format: "jsonv2",
      addressdetails: "1",
      zoom: "18",
      "accept-language": "ar",
      lat: "24.711223",
      lon: "46.674456",
    });
    const headers = new Headers(calls[0].init.headers);
    expect(headers.get("user-agent")).toBe("branch-address-lookup/1.0 (+https://app.example.com)");
    expect([...headers.keys()].sort()).toEqual(["accept", "user-agent"]);
    expect(calls[0].init.redirect).toBe("manual");
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(calls[0].init.body).toBeUndefined();
  });

  it("falls back through the district and city names OpenStreetMap uses", async () => {
    const cases: [Record<string, string>, { street: string | null; district: string | null; city: string | null }][] = [
      [{ road: "طريق الملك فهد", neighbourhood: "الورود", town: "الخرج" }, { street: "طريق الملك فهد", district: "الورود", city: "الخرج" }],
      [{ quarter: "السليمانية", village: "ثادق" }, { street: null, district: "السليمانية", city: "ثادق" }],
      [{ city_district: "وسط جدة", municipality: "جدة" }, { street: null, district: "وسط جدة", city: "جدة" }],
      [
        { road: "  شارع\n التحلية  ", suburb: "", neighbourhood: "الروضة", city: "جدة", town: "ignored" },
        { street: "شارع التحلية", district: "الروضة", city: "جدة" },
      ],
      [{ state: "منطقة الرياض", country: "السعودية" }, { street: null, district: null, city: null }],
      [{ road: "ط".repeat(300) }, { street: "ط".repeat(120), district: null, city: null }],
    ];
    for (const [address, expected] of cases) {
      const { fetcher } = fakeFetch({ [NOMINATIM]: json({ address }) });
      expect(await reverseGeocode("24.7", "46.6", fetcher)).toEqual(expected);
    }
  });

  it("gives an empty address on any failure and never throws", async () => {
    const empty = { street: null, district: null, city: null };
    const failures: (() => Response)[] = [
      json({ error: "Unable to geocode" }),
      json({ address: { road: 5 } }),
      json({ address: "Riyadh" }),
      json([RIYADH]),
      json(RIYADH, 500),
      json(RIYADH, 429),
      redirect("https://evil.example/reverse"),
      () => new Response("<html>busy</html>", { status: 200 }),
      () => new Response(null, { status: 200 }),
      () => new Response(JSON.stringify({ address: { road: "x".repeat(70_000) } }), { status: 200 }),
    ];
    for (const answer of failures) {
      const { fetcher } = fakeFetch({ [NOMINATIM]: answer });
      expect(await reverseGeocode("24.7", "46.6", fetcher)).toEqual(empty);
    }
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await reverseGeocode("24.7", "46.6", down)).toEqual(empty);

    // Impossible coordinates are never sent.
    const { fetcher, calls } = fakeFetch({ [NOMINATIM]: json(RIYADH) });
    expect(await reverseGeocode("124.7", "46.6", fetcher)).toEqual(empty);
    expect(await reverseGeocode("abc", "46.6", fetcher)).toEqual(empty);
    expect(calls).toEqual([]);

    // Without a public address to name itself with, the server does not ask at all.
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(await reverseGeocode("24.7", "46.6", fetcher)).toEqual(empty);
    expect(calls).toEqual([]);
  });
});

describe("lookupBranchLocation", () => {
  it("turns a share link into a suggested address", async () => {
    const { fetcher, calls } = fakeFetch({
      "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9": redirect(LONG),
      [NOMINATIM]: json(RIYADH),
    });
    expect(await lookupBranchLocation(` ${SHORT} `, fetcher)).toEqual({
      ok: true,
      suggestion: {
        mapsUrl: SHORT,
        latitude: "24.711223",
        longitude: "46.674456",
        placeName: "مطعم البيك",
        street: "شارع العليا",
        district: "حي العليا",
        city: "الرياض",
      },
    });
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual(["maps.app.goo.gl", "nominatim.openstreetmap.org"]);
  });

  it("keeps the coordinates when the address is not found, and asks nothing for a link without coordinates", async () => {
    const noAddress = fakeFetch({ [NOMINATIM]: json({ error: "Unable to geocode" }) });
    expect(await lookupBranchLocation("https://maps.google.com/?q=24.7136,46.6753", noAddress.fetcher)).toEqual({
      ok: true,
      suggestion: {
        mapsUrl: "https://maps.google.com/?q=24.7136,46.6753",
        latitude: "24.713600",
        longitude: "46.675300",
        placeName: null,
        street: null,
        district: null,
        city: null,
      },
    });

    const none = fakeFetch({});
    expect(await lookupBranchLocation("https://www.google.com/maps/place/Al+Baik/data=!4m2", none.fetcher)).toMatchObject({
      ok: true,
      suggestion: { latitude: null, longitude: null, placeName: "Al Baik", street: null },
    });
    expect(await lookupBranchLocation("https://evil.example/maps", none.fetcher)).toEqual({ ok: false, reason: "bad_link" });
    expect(none.calls).toEqual([]);

    const outside = fakeFetch({ "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9": redirect("https://evil.example/") });
    expect(await lookupBranchLocation(SHORT, outside.fetcher)).toEqual({ ok: false, reason: "outside_allowlist" });
    expect(outside.calls).toHaveLength(1);
  });
});

describe("checkBranchLocation", () => {
  it("tidies the address, and lets a long link's own coordinates win over the form's", () => {
    expect(
      checkBranchLocation({ mapsUrl: ` ${LONG} `, latitude: "1", longitude: "2", street: "  شارع   العليا ", district: "", city: "الرياض\n" }),
    ).toEqual({
      ok: true,
      location: { mapsUrl: LONG, latitude: "24.711223", longitude: "46.674456", street: "شارع العليا", district: null, city: "الرياض" },
    });
    expect(checkBranchLocation({ mapsUrl: SHORT, latitude: "24.7112233", longitude: "46.6744556" })).toMatchObject({
      ok: true,
      location: { mapsUrl: SHORT, latitude: "24.711223", longitude: "46.674456" },
    });
    expect(checkBranchLocation({ mapsUrl: SHORT })).toMatchObject({ ok: true, location: { latitude: null, longitude: null } });
    // No link: an address typed by hand is kept, coordinates are not.
    expect(checkBranchLocation({ mapsUrl: "", latitude: "24.7", longitude: "46.6", city: "الرياض" })).toEqual({
      ok: true,
      location: { mapsUrl: null, latitude: null, longitude: null, street: null, district: null, city: "الرياض" },
    });
    expect(branchAddress({ street: "شارع العليا", district: null, city: "الرياض" })).toBe("شارع العليا، الرياض");
    expect(branchAddress({ street: null, district: null, city: null })).toBeNull();
  });

  it("refuses a bad link with a message that says which links work, bad coordinates and long text", () => {
    for (const mapsUrl of ["https://evil.example/maps", "http://maps.app.goo.gl/AbCdEf", "javascript:alert(1)", "العليا"]) {
      const checked = checkBranchLocation({ mapsUrl });
      expect(checked.ok).toBe(false);
      if (!checked.ok) expect(checked.message).toContain("https://maps.app.goo.gl/...");
    }
    for (const [latitude, longitude] of [["91", "46.6"], ["24.7", "181"], ["24.7", ""], ["", "46.6"], ["24.7; drop", "46.6"], ["1e1", "46.6"]]) {
      expect(checkBranchLocation({ mapsUrl: SHORT, latitude, longitude }).ok, `${latitude},${longitude}`).toBe(false);
    }
    expect(checkBranchLocation({ street: "ش".repeat(121) })).toMatchObject({ ok: false });
    expect(checkBranchLocation({ street: "ش".repeat(120) })).toMatchObject({ ok: true });
  });
});

describe("branch location in the database", () => {
  let app: Pool;

  type Shop = { id: string; slug: string; branchId: string };

  async function shop(branchName = "الرئيسي"): Promise<Shop> {
    const id = randomUUID();
    const slug = `loc-${id.slice(0, 8)}`;
    const branchId = await withTenant(app, id, async (c) => {
      await c.query("insert into establishments (id, name, slug) values ($1, 'مطعم', $2)", [id, slug]);
      const b = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, $2) returning id", [id, branchName]);
      return b.rows[0].id;
    });
    return { id, slug, branchId };
  }

  beforeAll(() => {
    app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 3 });
  });

  afterAll(async () => {
    await app.end();
  });

  const olaya = { mapsUrl: SHORT, latitude: "24.7112233", longitude: "46.6744556", street: "شارع العليا", district: "حي العليا", city: "الرياض" };

  it("saves a branch's location, changes it, and clears it", async () => {
    const s = await shop();
    expect(await listBranchLocations(app, s.id)).toEqual([
      { id: s.branchId, mapsUrl: null, latitude: null, longitude: null, street: null, district: null, city: null },
    ]);
    expect(await setBranchLocation(app, s.id, s.branchId, olaya)).toEqual({ ok: true });
    expect(await listBranchLocations(app, s.id)).toEqual([
      { id: s.branchId, mapsUrl: SHORT, latitude: "24.711223", longitude: "46.674456", street: "شارع العليا", district: "حي العليا", city: "الرياض" },
    ]);

    // A new link saved without a lookup drops the old link's coordinates.
    expect(await setBranchLocation(app, s.id, s.branchId, { mapsUrl: "https://goo.gl/maps/AbCdEfGh1234", street: "طريق الملك فهد" })).toEqual({ ok: true });
    expect(await listBranchLocations(app, s.id)).toEqual([
      { id: s.branchId, mapsUrl: "https://goo.gl/maps/AbCdEfGh1234", latitude: null, longitude: null, street: "طريق الملك فهد", district: null, city: null },
    ]);

    expect(await setBranchLocation(app, s.id, s.branchId, {})).toEqual({ ok: true });
    expect((await listBranchLocations(app, s.id))[0]).toMatchObject({ mapsUrl: null, latitude: null, street: null });
  });

  it("counts address lookups per shop and stops at the daily limit, until the next day", async () => {
    const a = await shop();
    const b = await shop();
    for (let i = 0; i < MAX_LOCATION_LOOKUPS_PER_DAY; i++) expect(await countLocationLookup(app, a.id)).toBe(true);
    expect(await countLocationLookup(app, a.id)).toBe(false);
    expect(await countLocationLookup(app, a.id)).toBe(false);
    // Another shop has its own allowance.
    expect(await countLocationLookup(app, b.id)).toBe(true);
    // A new day starts the count again.
    await withTenant(app, a.id, (c) => c.query("update establishments set location_lookups_day = current_date - 1 where id = $1", [a.id]));
    expect(await countLocationLookup(app, a.id)).toBe(true);
    const { rows } = await withTenant(app, a.id, (c) => c.query<{ n: number }>("select location_lookups as n from establishments where id = $1", [a.id]));
    expect(rows[0].n).toBe(1);
  });

  it("lookups pressed together cannot pass the daily limit", async () => {
    const a = await shop();
    const results = await Promise.all(Array.from({ length: MAX_LOCATION_LOOKUPS_PER_DAY + 10 }, () => countLocationLookup(app, a.id)));
    expect(results.filter(Boolean)).toHaveLength(MAX_LOCATION_LOOKUPS_PER_DAY);
  });

  it("refuses a link that is not Google Maps and leaves the branch as it was", async () => {
    const s = await shop();
    await setBranchLocation(app, s.id, s.branchId, olaya);
    const result = await setBranchLocation(app, s.id, s.branchId, { ...olaya, mapsUrl: "https://evil.example/maps/@24.7,46.6,15z" });
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect((await listBranchLocations(app, s.id))[0].mapsUrl).toBe(SHORT);
  });

  it("treats another establishment's branch as not found and does not touch it", async () => {
    const mine = await shop();
    const theirs = await shop();
    await setBranchLocation(app, theirs.id, theirs.branchId, olaya);

    expect(await setBranchLocation(app, mine.id, theirs.branchId, { mapsUrl: LONG, city: "جدة" })).toEqual({ ok: false, reason: "not_found" });
    expect(await setBranchLocation(app, mine.id, randomUUID(), olaya)).toEqual({ ok: false, reason: "not_found" });
    expect(await setBranchLocation(app, mine.id, "not-an-id", olaya)).toEqual({ ok: false, reason: "not_found" });

    expect((await listBranchLocations(app, theirs.id))[0]).toMatchObject({ mapsUrl: SHORT, city: "الرياض" });
    expect((await listBranchLocations(app, mine.id)).map((b) => b.id)).toEqual([mine.branchId]);
    expect((await listBranchLocations(app, mine.id))[0].mapsUrl).toBeNull();
  });

  it("the database itself refuses a non-https link, half a coordinate, an impossible one and blank text", async () => {
    const s = await shop();
    const update = (set: string) => withTenant(app, s.id, (c) => c.query(`update branches set ${set} where id = $1`, [s.branchId]));
    for (const set of [
      "maps_url = 'http://maps.app.goo.gl/AbCdEf'",
      "maps_url = 'javascript:alert(1)'",
      `maps_url = 'https://www.google.com/maps?q=${"a".repeat(2100)}'`,
      "latitude = 24.7",
      "longitude = 46.6",
      "latitude = 91, longitude = 46.6",
      "latitude = 24.7, longitude = 181",
      "street = '   '",
      `district = '${"ح".repeat(121)}'`,
      "city = ''",
    ]) {
      await expect(update(set), set).rejects.toMatchObject({ code: "23514" });
    }
    await expect(update("latitude = 24.7112233, longitude = 46.6744556")).resolves.toBeDefined();
  });

  it("lists only the slug's branches on public pages, with nothing but name, address and link", async () => {
    const a = await shop("فرع العليا");
    const b = await shop("فرع جدة");
    await setBranchLocation(app, a.id, a.branchId, olaya);
    await setBranchLocation(app, b.id, b.branchId, { mapsUrl: LONG, city: "جدة" });
    const second = await withTenant(app, a.id, async (c) => {
      const r = await c.query<{ id: string }>(
        "insert into branches (establishment_id, name, created_at) values ($1, 'فرع النخيل', now() + interval '1 second') returning id",
        [a.id],
      );
      return r.rows[0].id;
    });

    expect(await listPublicBranches(app, a.slug)).toEqual([
      { id: a.branchId, name: "فرع العليا", street: "شارع العليا", district: "حي العليا", city: "الرياض", mapsUrl: SHORT },
      { id: second, name: "فرع النخيل", street: null, district: null, city: null, mapsUrl: null },
    ]);
    expect(await listPublicBranches(app, b.slug)).toEqual([
      { id: b.branchId, name: "فرع جدة", street: null, district: null, city: "جدة", mapsUrl: LONG },
    ]);
    expect(await listPublicBranches(app, "no-such-shop")).toEqual([]);
    expect(await listPublicBranches(app, "Not A Slug")).toEqual([]);
  });

  it("row level security shows a public visitor that one establishment's branches, read-only", async () => {
    const a = await shop();
    const b = await shop();
    const seen = await withDbContext(app, { publicSlug: a.slug }, async (c) => {
      const { rows } = await c.query<{ id: string }>("select id from branches");
      const changed = await c.query("update branches set city = 'x'");
      const removed = await c.query("delete from branches");
      return { ids: rows.map((r) => r.id), changed: changed.rowCount, removed: removed.rowCount };
    });
    expect(seen).toEqual({ ids: [a.branchId], changed: 0, removed: 0 });
    await expect(
      withDbContext(app, { publicSlug: a.slug }, (c) => c.query("insert into branches (establishment_id, name) values ($1, 'x')", [a.id])),
    ).rejects.toMatchObject({ code: "42501" });
    // No slug and no session: nothing at all.
    expect(await withDbContext(app, {}, async (c) => (await c.query("select id from branches where id = any($1)", [[a.branchId, b.branchId]])).rowCount)).toBe(0);
  });

  it("gives the customer's order page the branch's map link", async () => {
    const s = await shop();
    const input = ticketInputSchema.parse({ branchId: s.branchId, number: "12", customerName: "سارة" });
    const created = await createTicket(app, s.id, input, "dashboard");
    if (!created.ok) throw new Error("setup");
    expect((await getCustomerTicket(app, created.ticket.publicToken))?.branchMapsUrl).toBeNull();
    await setBranchLocation(app, s.id, s.branchId, olaya);
    expect((await getCustomerTicket(app, created.ticket.publicToken))?.branchMapsUrl).toBe(SHORT);
  });
});
