import { describe, expect, it } from "vitest";
import { MAX_CART_LINES, MAX_LINE_QUANTITY, addLine, formatHalalas, halalas, hasChoices, lineKey, parseCart, priceCart, setLineQuantity, type Catalogue, type CartLine } from "./cart";

const catalogue: Catalogue = {
  latte: {
    name: "لاتيه",
    price: "17.50",
    sizes: [
      { id: "m", name: "وسط", price: "19.50" },
      { id: "l", name: "كبير", price: "22.00" },
    ],
    addons: [
      { id: "shot", name: "شوت إضافي", price: "3.00" },
      { id: "oat", name: "حليب الشوفان", price: "2.50" },
    ],
    groups: [],
  },
  cookie: { name: "كوكيز", price: "0.10", sizes: [], addons: [], groups: [] },
  tea: {
    name: "شاي",
    price: "8.00",
    sizes: [],
    addons: [{ id: "mint", name: "نعناع", price: "1.00" }],
    groups: [
      { id: "g-sugar", name: "السكر", required: true, max: 1, choices: [{ id: "none", name: "بدون سكر", price: "0.00" }, { id: "mid", name: "وسط", price: "0.00" }] },
      { id: "g-extra", name: "نكهة", required: false, max: 2, choices: [{ id: "cardamom", name: "هيل", price: "0.50" }, { id: "saffron", name: "زعفران", price: "2.00" }, { id: "rose", name: "ورد", price: "1.00" }] },
    ],
  },
};

const line = (over: Partial<CartLine> = {}): CartLine => ({ itemId: "latte", sizeId: null, addonIds: [], quantity: 1, ...over });

describe("halalas", () => {
  it("reads the amount exactly", () => {
    expect(halalas("17.50")).toBe(1750);
    expect(halalas("18")).toBe(1800);
    expect(halalas("0.05")).toBe(5);
    expect(halalas("99999999.99")).toBe(9999999999);
  });

  it("formats back with two decimals", () => {
    expect(formatHalalas(1750)).toBe("17.50");
    expect(formatHalalas(5)).toBe("0.05");
    expect(formatHalalas(0)).toBe("0.00");
    expect(formatHalalas(9999999999)).toBe("99999999.99");
  });
});

describe("priceCart", () => {
  it("adds up without float error", () => {
    // 0.10 three times is 0.30000000000000004 in floats.
    const cart = priceCart([line({ itemId: "cookie", quantity: 3 })], catalogue);
    expect(cart.total).toBe(30);
    expect(formatHalalas(cart.total)).toBe("0.30");
  });

  it("a size replaces the item's price and add-ons are added to it", () => {
    const cart = priceCart([line({ sizeId: "l", addonIds: ["shot", "oat"], quantity: 2 })], catalogue);
    expect(cart.lines[0]).toMatchObject({ name: "لاتيه", detail: "كبير، شوت إضافي، حليب الشوفان", unit: 2750, total: 5500 });
    expect(cart.count).toBe(2);
    expect(cart.total).toBe(5500);
  });

  it("an item with sizes, taken at its own price, is named as the base size", () => {
    expect(priceCart([line()], catalogue).lines[0]).toMatchObject({ detail: "عادي", unit: 1750, total: 1750 });
    expect(priceCart([line({ addonIds: ["shot"] })], catalogue).lines[0]).toMatchObject({ detail: "عادي، شوت إضافي" });
  });

  it("an item with no sizes and no add-ons has no detail", () => {
    expect(priceCart([line({ itemId: "cookie" })], catalogue).lines[0]).toMatchObject({ detail: null, unit: 10, total: 10 });
  });

  it("drops a line whose item, size or add-on is no longer on the menu", () => {
    const cart = priceCart(
      [line({ itemId: "gone" }), line({ sizeId: "xl" }), line({ addonIds: ["shot", "syrup"] }), line({ itemId: "cookie", quantity: 2 })],
      catalogue,
    );
    expect(cart.lines.map((l) => l.itemId)).toEqual(["cookie"]);
    expect(cart.total).toBe(20);
  });

  it("does not read inherited object keys as items", () => {
    expect(priceCart([line({ itemId: "constructor" }), line({ itemId: "__proto__" })], catalogue).lines).toEqual([]);
  });

  it("uses the price on the menu now, not one kept in the cart", () => {
    const dearer: Catalogue = { ...catalogue, cookie: { ...catalogue.cookie, price: "12.00" } };
    expect(priceCart([line({ itemId: "cookie" })], dearer).total).toBe(1200);
  });
});

describe("addLine and setLineQuantity", () => {
  it("the same choice again raises the quantity, whatever the add-on order", () => {
    let lines = addLine([], line({ addonIds: ["shot", "oat"] }));
    lines = addLine(lines, line({ addonIds: ["oat", "shot"], quantity: 2 }));
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(3);
    expect(lineKey(line({ addonIds: ["shot", "oat"] }))).toBe(lineKey(line({ addonIds: ["oat", "shot"] })));
  });

  it("a different size is a different line", () => {
    expect(addLine(addLine([], line()), line({ sizeId: "l" }))).toHaveLength(2);
  });

  it("caps the quantity of a line and the number of lines", () => {
    expect(addLine([line({ quantity: 98 })], line({ quantity: 5 }))[0].quantity).toBe(MAX_LINE_QUANTITY);
    let lines: CartLine[] = [];
    for (let i = 0; i < MAX_CART_LINES + 5; i++) lines = addLine(lines, line({ itemId: `item-${i}` }));
    expect(lines).toHaveLength(MAX_CART_LINES);
  });

  it("sets a quantity, and zero removes the line", () => {
    const lines = [line(), line({ itemId: "cookie" })];
    expect(setLineQuantity(lines, lineKey(lines[0]), 4)[0].quantity).toBe(4);
    expect(setLineQuantity(lines, lineKey(lines[0]), 500)[0].quantity).toBe(MAX_LINE_QUANTITY);
    expect(setLineQuantity(lines, lineKey(lines[0]), 0).map((l) => l.itemId)).toEqual(["cookie"]);
  });
});

describe("parseCart", () => {
  it("keeps well formed lines", () => {
    expect(parseCart([{ itemId: "latte", sizeId: "l", addonIds: ["shot"], quantity: 2 }])).toEqual([{ itemId: "latte", sizeId: "l", addonIds: ["shot"], quantity: 2 }]);
  });

  it("drops anything else instead of trusting it", () => {
    expect(parseCart(null)).toEqual([]);
    expect(parseCart("[]")).toEqual([]);
    expect(parseCart({ itemId: "latte" })).toEqual([]);
    expect(
      parseCart([
        null,
        7,
        { itemId: "", sizeId: null, addonIds: [], quantity: 1 },
        { itemId: "latte", sizeId: 5, addonIds: [], quantity: 1 },
        { itemId: "latte", sizeId: null, addonIds: "shot", quantity: 1 },
        { itemId: "latte", sizeId: null, addonIds: [], quantity: 1.5 },
        { itemId: "latte", sizeId: null, addonIds: [], quantity: 0 },
        { itemId: "latte", sizeId: null, addonIds: [], quantity: "2" },
        { itemId: "x".repeat(65), sizeId: null, addonIds: [], quantity: 1 },
      ]),
    ).toEqual([]);
  });

  it("caps quantities and merges repeated lines", () => {
    const parsed = parseCart([
      { itemId: "latte", sizeId: null, addonIds: [], quantity: 1000 },
      { itemId: "latte", sizeId: null, addonIds: [], quantity: 3 },
    ]);
    expect(parsed).toEqual([{ itemId: "latte", sizeId: null, addonIds: [], quantity: MAX_LINE_QUANTITY }]);
  });
});

describe("groups of choices", () => {
  const tea = (addonIds: string[]) => priceCart([line({ itemId: "tea", addonIds })], catalogue);

  it("prices the choices and names them before the add-ons", () => {
    expect(tea(["mint", "saffron", "mid"]).lines[0]).toMatchObject({ unit: 1100, detail: "وسط، زعفران، نعناع" });
  });

  it("drops a line whose required group has no answer, or that picks too many", () => {
    expect(tea(["saffron"]).lines).toEqual([]);
    expect(tea(["none", "mid"]).lines).toEqual([]);
    expect(tea(["mid", "cardamom", "saffron", "rose"]).lines).toEqual([]);
  });

  it("drops a line whose choice left the menu", () => {
    expect(tea(["mid", "gone"]).lines).toEqual([]);
  });

  it("asks before adding only when there is something to ask", () => {
    expect(hasChoices(catalogue.tea)).toBe(true);
    expect(hasChoices(catalogue.latte)).toBe(true);
    expect(hasChoices(catalogue.cookie)).toBe(false);
  });
});
