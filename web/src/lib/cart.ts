/**
 * The customer's cart on the menu page: the items they picked, kept in their
 * own browser. Where the branch takes online orders the cart is sent as an
 * order, and the server prices it again with this same code and today's menu;
 * elsewhere it is a list to show the cashier.
 *
 * The cart stores only ids and quantities. Names and prices always come from
 * the menu the server just rendered, so a price that changed, or an item that
 * was removed or sold out, never lingers in an old cart. Money is counted in
 * whole halalas, never as a float.
 */

import { formatAmount } from "./price";

export const MAX_CART_LINES = 50;
export const MAX_LINE_QUANTITY = 99;
/** Add-ons and choices together, on one line. */
export const MAX_EXTRAS_PER_LINE = 40;
/** What the item's own price is called when the item also has sizes. */
export const BASE_SIZE_NAME = "عادي";

/** One choice in the cart: an item, at most one size, any extras (paid add-ons and choices of its groups), and how many. */
export type CartLine = { itemId: string; sizeId: string | null; addonIds: string[]; quantity: number };

export type CatalogueOption = { id: string; name: string; price: string };
/** A question about the item (kind of milk, sugar level): pick up to `max`, at least one when required. */
export type CatalogueGroup = { id: string; name: string; required: boolean; max: number; choices: CatalogueOption[] };
/** What the cart needs to know about an item that can be ordered now. Prices are NUMERIC text. */
export type CatalogueItem = { name: string; price: string; sizes: CatalogueOption[]; addons: CatalogueOption[]; groups: CatalogueGroup[] };
/** Items by id. Items that are sold out are left out, so the cart drops them. */
export type Catalogue = Record<string, CatalogueItem>;

export type PricedLine = CartLine & {
  key: string;
  name: string;
  /** The size and add-ons in words, or null for the plain item. */
  detail: string | null;
  /** Price of one, in halalas. */
  unit: number;
  /** Price of the line, in halalas. */
  total: number;
};

export type PricedCart = { lines: PricedLine[]; count: number; total: number };

/** "17.50" -> 1750. Exact: the amount is read from the text, not through a float. */
export function halalas(numeric: string): number {
  return Number(formatAmount(numeric).replace(".", ""));
}

/** 1750 -> "17.50". */
export function formatHalalas(amount: number): string {
  return `${Math.trunc(amount / 100)}.${String(amount % 100).padStart(2, "0")}`;
}

/** The same item with the same size and add-ons is one line, whatever order the add-ons were picked in. */
export function lineKey(line: Pick<CartLine, "itemId" | "sizeId" | "addonIds">): string {
  return [line.itemId, line.sizeId ?? "", ...[...line.addonIds].sort()].join("|");
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

/** Reads a cart saved earlier. Anything that is not a well formed line is dropped, never trusted. */
export function parseCart(raw: unknown): CartLine[] {
  if (!Array.isArray(raw)) return [];
  let lines: CartLine[] = [];
  for (const entry of raw.slice(0, MAX_CART_LINES)) {
    if (typeof entry !== "object" || entry === null) continue;
    const { itemId, sizeId, addonIds, quantity } = entry as Record<string, unknown>;
    if (!isId(itemId) || !(sizeId === null || isId(sizeId))) continue;
    if (!Array.isArray(addonIds) || addonIds.length > MAX_EXTRAS_PER_LINE || !addonIds.every(isId)) continue;
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) continue;
    lines = addLine(lines, { itemId, sizeId, addonIds: [...new Set(addonIds)], quantity });
  }
  return lines;
}

/** Adds to the cart. The same choice again raises its quantity instead of adding a line. */
export function addLine(lines: CartLine[], added: CartLine): CartLine[] {
  const key = lineKey(added);
  const quantity = Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.trunc(added.quantity)));
  if (lines.some((line) => lineKey(line) === key)) {
    return lines.map((line) => (lineKey(line) === key ? { ...line, quantity: Math.min(MAX_LINE_QUANTITY, line.quantity + quantity) } : line));
  }
  if (lines.length >= MAX_CART_LINES) return lines;
  return [...lines, { ...added, addonIds: [...added.addonIds].sort(), quantity }];
}

/** Sets how many of one line. Zero or less removes the line. */
export function setLineQuantity(lines: CartLine[], key: string, quantity: number): CartLine[] {
  if (quantity <= 0) return lines.filter((line) => lineKey(line) !== key);
  const capped = Math.min(MAX_LINE_QUANTITY, Math.trunc(quantity));
  return lines.map((line) => (lineKey(line) === key ? { ...line, quantity: capped } : line));
}

/** How many of a group's choices are picked. */
export function pickedIn(group: CatalogueGroup, extraIds: string[]): number {
  return group.choices.filter((choice) => extraIds.includes(choice.id)).length;
}

/** The first group whose rule the picks break: a required one left empty, or too many picked. */
export function unansweredGroup(item: CatalogueItem, extraIds: string[]): CatalogueGroup | null {
  return item.groups.find((group) => {
    const picked = pickedIn(group, extraIds);
    return picked > group.max || (group.required && group.choices.length > 0 && picked === 0);
  }) ?? null;
}

/** True when adding the item needs an answer or offers one: a size, an add-on or a group. */
export function hasChoices(item: CatalogueItem): boolean {
  return item.sizes.length > 0 || item.addons.length > 0 || item.groups.some((group) => group.choices.length > 0);
}

/**
 * The cart with today's names and prices. A line is left out when its item, its
 * size or one of its extras is no longer on the menu, when the item is sold
 * out, or when its picks no longer fit the item's groups.
 */
export function priceCart(lines: CartLine[], catalogue: Catalogue, baseSize = BASE_SIZE_NAME): PricedCart {
  const priced: PricedLine[] = [];
  for (const line of lines) {
    const item = Object.hasOwn(catalogue, line.itemId) ? catalogue[line.itemId] : undefined;
    if (!item) continue;
    const size = line.sizeId === null ? null : item.sizes.find((option) => option.id === line.sizeId);
    if (size === undefined) continue;
    // In the menu's own order: the groups' choices, then the paid add-ons.
    const offered = [...item.groups.flatMap((group) => group.choices), ...item.addons];
    const chosen = offered.filter((option) => line.addonIds.includes(option.id));
    if (chosen.length !== line.addonIds.length || unansweredGroup(item, line.addonIds)) continue;
    const unit = halalas(size ? size.price : item.price) + chosen.reduce((sum, option) => sum + halalas(option.price), 0);
    // An item that has sizes always names one: its own price is the base size, as on the menu and in the chooser.
    const sizeName = size?.name ?? (item.sizes.length > 0 ? baseSize : null);
    const words = [sizeName, ...chosen.map((option) => option.name)].filter((word): word is string => Boolean(word));
    priced.push({ ...line, key: lineKey(line), name: item.name, detail: words.length > 0 ? words.join(baseSize === BASE_SIZE_NAME ? "، " : ", ") : null, unit, total: unit * line.quantity });
  }
  return {
    lines: priced,
    count: priced.reduce((sum, line) => sum + line.quantity, 0),
    total: priced.reduce((sum, line) => sum + line.total, 0),
  };
}
