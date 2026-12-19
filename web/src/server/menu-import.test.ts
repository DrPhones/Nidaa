import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { ClaudeMenuExtractor } from "./claude-menu-extractor";
import { withTenant } from "./db/tenant";
import { getMenu, setItemPublished, updateItem, itemInputSchema } from "./menu";
import {
  MAX_IMAGES,
  MAX_IMAGE_BYTES,
  MAX_IMPORTS_PER_DAY,
  MenuImportError,
  detectImageType,
  importMenuFromImages,
  normalizePrice,
  type MenuExtraction,
  type MenuExtractor,
  type MenuImage,
} from "./menu-import";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

const sampleMenu: MenuExtraction = {
  sections: [
    {
      name_ar: "الأطباق الرئيسية",
      name_en: "Mains",
      items: [
        { name_ar: "برياني دجاج", name_en: "Chicken Biryani", description_ar: null, price: "٢٥٫٥٠ ر.س" },
        { name_ar: "مندي", name_en: null, description_ar: "صغير 30، كبير 55", price: null },
      ],
    },
    { name_ar: "فارغ", name_en: null, items: [] },
  ],
};

/** Test double: returns a fixed extraction, or throws the given error. */
class FakeExtractor implements MenuExtractor {
  readonly model = "fake-model";
  calls = 0;
  received: MenuImage[][] = [];
  constructor(private readonly result: MenuExtraction | MenuImportError) {}
  async extract(images: MenuImage[]) {
    this.calls++;
    this.received.push(images);
    if (this.result instanceof MenuImportError) throw this.result;
    return { menu: this.result, usage: { inputTokens: 1500, outputTokens: 400 } };
  }
}

let app: Pool;
let owner: Client;

async function newShop() {
  const id = randomUUID();
  const userId = randomUUID();
  await owner.query("insert into app_users (id, email) values ($1, $2)", [userId, `${userId}@example.com`]);
  await withTenant(app, id, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'Import', $2)", [id, `imp-${id.slice(0, 8)}`]);
    await c.query("insert into memberships (establishment_id, user_id, role) values ($1, $2, 'owner')", [id, userId]);
  });
  return { establishmentId: id, userId };
}

beforeAll(async () => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 3 });
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("image and price checks", () => {
  it("recognises real image bytes and ignores everything else", () => {
    expect(detectImageType(JPEG)).toBe("image/jpeg");
    expect(detectImageType(PNG)).toBe("image/png");
    expect(detectImageType(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(detectImageType(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageType(Buffer.from("%PDF-1.7"))).toBeNull();
  });

  it("normalizes printed prices and refuses to guess", () => {
    expect(normalizePrice("٢٥٫٥٠ ر.س")).toBe("25.50");
    expect(normalizePrice("SR 18")).toBe("18");
    expect(normalizePrice("25 ريال")).toBe("25");
    expect(normalizePrice("15 - 25")).toBeNull();
    expect(normalizePrice("12.345")).toBeNull();
    expect(normalizePrice("")).toBeNull();
    expect(normalizePrice(null)).toBeNull();
  });
});

describe("importMenuFromImages", () => {
  it("reads up to four photos together, in order, and refuses more before calling the model", async () => {
    const shop = await newShop();
    const photo = (n: number): MenuImage => ({ data: Buffer.concat([JPEG, Buffer.from([n])]), mediaType: "image/jpeg" });
    const four = [1, 2, 3, 4].map(photo);
    const extractor = new FakeExtractor(sampleMenu);
    expect(await importMenuFromImages(app, shop, four, extractor)).toEqual({ ok: true, sections: 1, items: 2 });
    expect(extractor.received).toEqual([four]);

    const refused = new FakeExtractor(sampleMenu);
    const five = [1, 2, 3, 4, 5].map(photo);
    expect(await importMenuFromImages(app, shop, five, refused)).toEqual({ ok: false, reason: "invalid_image" });
    expect(await importMenuFromImages(app, shop, [], refused)).toEqual({ ok: false, reason: "invalid_image" });
    const big = { data: Buffer.alloc(MAX_IMAGE_BYTES), mediaType: "image/jpeg" as const };
    expect(await importMenuFromImages(app, shop, [big, big, big], refused)).toEqual({ ok: false, reason: "invalid_image" });
    expect(refused.calls).toBe(0);
    expect(MAX_IMAGES).toBe(4);
    // Refused requests do not use up the daily allowance.
    const { rows } = await withTenant(app, shop.establishmentId, (c) => c.query<{ n: number }>("select count(*)::int as n from menu_imports"));
    expect(rows[0].n).toBe(1);
  });

  it("saves everything as drafts whose prices must be reviewed before publishing", async () => {
    const shop = await newShop();
    const result = await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(sampleMenu));
    expect(result).toEqual({ ok: true, sections: 1, items: 2 });

    const menu = await getMenu(app, shop.establishmentId);
    expect(menu).toHaveLength(1);
    expect(menu[0].items.map((i) => [i.nameAr, i.price, i.status, i.priceNeedsReview])).toEqual([
      ["برياني دجاج", "25.50", "draft", true],
      ["مندي", "0.00", "draft", true],
    ]);

    const biryani = menu[0].items[0];
    expect(await setItemPublished(app, shop.establishmentId, biryani.id, true)).toEqual({
      ok: false,
      reason: "price_needs_review",
    });
    await updateItem(
      app,
      shop.establishmentId,
      biryani.id,
      itemInputSchema.parse({ sectionId: biryani.sectionId, nameAr: biryani.nameAr, price: biryani.price }),
      shop.userId,
    );
    expect(await setItemPublished(app, shop.establishmentId, biryani.id, true)).toEqual({ ok: true });
  });

  it("records each import with its token usage", async () => {
    const shop = await newShop();
    await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(sampleMenu));
    const { rows } = await withTenant(app, shop.establishmentId, (c) =>
      c.query("select status, model, input_tokens, output_tokens, items_created from menu_imports"),
    );
    expect(rows).toEqual([{ status: "done", model: "fake-model", input_tokens: 1500, output_tokens: 400, items_created: 2 }]);
  });

  it("stops at the daily limit without calling the model, failed attempts included", async () => {
    const shop = await newShop();
    const failing = new FakeExtractor(new MenuImportError("unreadable"));
    for (let i = 0; i < MAX_IMPORTS_PER_DAY; i++) {
      expect(await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], failing)).toEqual({
        ok: false,
        reason: "unreadable",
      });
    }
    const extractor = new FakeExtractor(sampleMenu);
    expect(await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], extractor)).toEqual({
      ok: false,
      reason: "daily_limit",
    });
    expect(extractor.calls).toBe(0);
  });

  it("writes nothing when the photo has no readable items", async () => {
    const shop = await newShop();
    const empty = new FakeExtractor({ sections: [{ name_ar: "x", name_en: null, items: [] }] });
    expect(await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], empty)).toEqual({
      ok: false,
      reason: "unreadable",
    });
    expect(await getMenu(app, shop.establishmentId)).toEqual([]);
  });
});

/** Builds a real SDK client whose HTTP layer is replaced by `respond`. */
function sdkWith(respond: (req: { url: string; headers: Headers; body: Record<string, unknown> }) => Response) {
  const seen: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const client = new Anthropic({
    apiKey: "test-key-not-real",
    maxRetries: 0,
    fetch: async (url: RequestInfo | URL, init?: RequestInit) => {
      const req = { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
      seen.push(req);
      return respond(req);
    },
  });
  return { client, seen };
}

function messageResponse(text: string, stopReason = "end_turn"): Response {
  return new Response(
    JSON.stringify({
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content: [{ type: "text", text }],
      stop_reason: stopReason,
      stop_sequence: null,
      usage: { input_tokens: 2100, output_tokens: 350 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("ClaudeMenuExtractor (SDK request and response handling, no network)", () => {
  it("sends the image with a JSON schema and returns the parsed menu", async () => {
    const { client, seen } = sdkWith(() => messageResponse(JSON.stringify(sampleMenu)));
    const result = await new ClaudeMenuExtractor("claude-opus-5-5", client).extract([{ data: PNG, mediaType: "image/png" }]);

    expect(result.menu.sections[0].items[0].name_ar).toBe("برياني دجاج");
    expect(result.usage).toEqual({ inputTokens: 2100, outputTokens: 350 });
    const { url, headers, body } = seen[0];
    expect(url).toContain("/v1/messages");
    expect(headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.fallbacks).toBe("default");
    const content = (body.messages as { content: { type: string; source?: { data: string; media_type: string } }[] }[])[0]
      .content;
    expect(content[0].source).toEqual({ type: "base64", media_type: "image/png", data: PNG.toString("base64") });
    expect((body.output_config as { format: { type: string } }).format.type).toBe("json_schema");
  });

  it("sends several photos as image blocks in order, then says how many", async () => {
    const { client, seen } = sdkWith(() => messageResponse(JSON.stringify(sampleMenu)));
    const second = Buffer.concat([PNG, Buffer.from([7])]);
    await new ClaudeMenuExtractor("claude-opus-5-5", client).extract([
      { data: PNG, mediaType: "image/png" },
      { data: second, mediaType: "image/png" },
    ]);
    const content = (seen[0].body.messages as { content: { type: string; text?: string; source?: { data: string } }[] }[])[0].content;
    expect(content.map((c) => c.type)).toEqual(["image", "image", "text"]);
    expect(content[0].source?.data).toBe(PNG.toString("base64"));
    expect(content[1].source?.data).toBe(second.toString("base64"));
    expect(content[2].text).toContain("2 photos");
  });

  it("maps a refusal, a cut-off answer and a rejected key to clear errors", async () => {
    const refused = sdkWith(() => messageResponse("", "refusal"));
    await expect(new ClaudeMenuExtractor("m", refused.client).extract([{ data: PNG, mediaType: "image/png" }])).rejects.toMatchObject({
      code: "refused",
    });
    const cut = sdkWith(() => messageResponse('{"sections": [', "max_tokens"));
    await expect(new ClaudeMenuExtractor("m", cut.client).extract([{ data: PNG, mediaType: "image/png" }])).rejects.toMatchObject({
      code: "too_long",
    });
    const badKey = sdkWith(
      () =>
        new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
    );
    await expect(new ClaudeMenuExtractor("m", badKey.client).extract([{ data: PNG, mediaType: "image/png" }])).rejects.toMatchObject({
      code: "not_configured",
    });
  });
});
