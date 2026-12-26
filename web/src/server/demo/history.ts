import { formatHalalas, halalas } from "@/lib/cart";
import type { OrderType } from "@/lib/business-kind";
import type { DemoItem, DemoShop } from "./data";

/** Same numbers for the same seed, so a reset always brings back the same shop (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type DemoLine = { item: string; ar: string; en: string; options: { ar: string; en: string }[]; price: string; quantity: number };
export type DemoOrder = {
  branch: string;
  /** Minutes before now. */
  ago: number;
  status: "placed" | "waiting" | "ready" | "handed_over" | "cancelled";
  online: boolean;
  type: OrderType;
  table: string | null;
  car: string | null;
  customer: string | null;
  note: string | null;
  lines: DemoLine[];
  total: string;
  /** Minutes from order to ready, and from ready to collected. */
  prep: number;
  pickup: number;
  paid: "cash" | "card" | null;
  /** Which of the regular card holders ordered, if any. */
  card: number | null;
  rating: { stars: number; comment: string | null } | null;
};

export const DEMO_DAYS = 30;
export const DEMO_CARDS = 14;
/** Orders by hour of the local day: lunch and dinner for a restaurant, morning and evening for a cafe. */
const HOURS = {
  restaurant: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 7, 8, 5, 3, 3, 4, 7, 10, 12, 10, 6],
  cafe: [0, 0, 0, 0, 0, 0, 4, 10, 12, 9, 6, 5, 4, 4, 4, 6, 8, 8, 6, 6, 7, 7, 5, 3],
};

function pick<T>(random: () => number, list: readonly T[], weight: (value: T) => number = () => 1): T {
  let left = random() * list.reduce((sum, value) => sum + weight(value), 0);
  for (const value of list) {
    left -= weight(value);
    if (left < 0) return value;
  }
  return list[list.length - 1];
}

function line(random: () => number, item: DemoItem): DemoLine {
  const options: { ar: string; en: string }[] = [];
  let price = halalas(item.price);
  if (item.sizes && random() < 0.3) {
    const size = pick(random, item.sizes);
    price = halalas(size.price);
    options.push({ ar: size.ar, en: size.en });
  }
  for (const group of item.groups ?? []) {
    if (!group.required && random() < 0.6) continue;
    const choice = pick(random, group.choices);
    price += halalas(choice.price ?? "0");
    options.push({ ar: choice.ar, en: choice.en });
  }
  if (item.addons && random() < 0.2) {
    const addon = pick(random, item.addons);
    price += halalas(addon.price);
    options.push({ ar: addon.ar, en: addon.en });
  }
  return { item: item.key, ar: item.ar, en: item.en, options, price: formatHalalas(price), quantity: random() < 0.8 ? 1 : 2 };
}

function basket(random: () => number, shop: DemoShop): { lines: DemoLine[]; total: string } {
  const items = shop.sections.flatMap((s) => s.items);
  const wanted = shop.kind === "cafe" ? 1 + Math.floor(random() * 2.2) : 2 + Math.floor(random() * 3);
  const chosen = new Map<string, DemoLine>();
  for (let i = 0; i < wanted; i++) {
    const item = pick(random, items, (x) => x.weight);
    if (!chosen.has(item.key)) chosen.set(item.key, line(random, item));
  }
  const lines = [...chosen.values()];
  const total = lines.reduce((sum, l) => sum + halalas(l.price) * l.quantity, 0);
  return { lines, total: formatHalalas(total) };
}

function order(random: () => number, shop: DemoShop, branch: DemoShop["branches"][number], type: OrderType): Pick<DemoOrder, "branch" | "type" | "table" | "car" | "lines" | "total"> {
  return {
    branch: branch.key,
    type,
    table: type === "table" ? pick(random, branch.tables) : null,
    car: type === "car" ? pick(random, shop.cars) : null,
    ...basket(random, shop),
  };
}

/** Thirty days of finished orders. `localHour` is the hour now where the shop is. */
export function pastOrders(shop: DemoShop, localHour: number, localMinute: number): DemoOrder[] {
  const random = seeded(shop.kind === "cafe" ? 7 : 11);
  const byHour = HOURS[shop.kind === "cafe" ? "cafe" : "restaurant"];
  const sinceMidnight = localHour * 60 + localMinute;
  const orders: DemoOrder[] = [];
  for (let day = 0; day < DEMO_DAYS; day++) {
    // Busier at the weekend, and growing a little over the month.
    const count = Math.round((shop.kind === "cafe" ? 30 : 22) * (1.15 - day * 0.01) * (day % 7 < 2 ? 1.35 : 1));
    for (let n = 0; n < count; n++) {
      const hour = pick(random, byHour.map((w, h) => ({ w, h })), (x) => x.w).h;
      const ago = sinceMidnight + day * 1440 - (hour * 60 + Math.floor(random() * 60));
      const branch = pick(random, shop.branches, (b) => (b.key === "main" ? 3 : 2));
      const base = order(random, shop, branch, pick(random, branch.orderTypes, (t) => (t === "pickup" ? 3 : 2)));
      const online = random() < 0.62 || base.type !== "pickup";
      const cancelled = random() < 0.035;
      const rated = !cancelled && random() < 0.3;
      const comment = rated && random() < 0.35 ? pick(random, shop.comments) : null;
      const prep = Math.max(2, Math.round(branch.prepMinutes * (0.55 + random() * 0.8)));
      const pickup = 1 + Math.floor(random() * 6);
      const card = !cancelled && random() < 0.4 ? Math.floor(random() * random() * DEMO_CARDS) : null;
      const drawn = { online, cancelled, rated, comment, prep, pickup, card };
      // The rest of today has not happened yet; what is being prepared now comes from liveOrders.
      if (ago < 60) continue;
      orders.push({
        ...base,
        ago,
        status: drawn.cancelled ? "cancelled" : "handed_over",
        online: drawn.online,
        customer: null,
        note: null,
        prep: drawn.prep,
        pickup: drawn.pickup,
        paid: drawn.cancelled ? null : random() < 0.72 ? "card" : "cash",
        card: drawn.card,
        rating: drawn.rated ? { stars: drawn.comment?.stars ?? pick(random, [5, 4, 3], (s) => (s === 5 ? 7 : s === 4 ? 3 : 1)), comment: drawn.comment?.text ?? null } : null,
      });
    }
  }
  return orders;
}

/** What the shop is busy with at this moment, so its screens are alive when somebody opens them. */
export function liveOrders(shop: DemoShop): DemoOrder[] {
  const random = seeded(shop.kind === "cafe" ? 101 : 103);
  const branch = shop.branches[0];
  const slow = branch.prepMinutes;
  const live: { ago: number; status: DemoOrder["status"]; type: OrderType; online: boolean; note?: boolean }[] = [
    { ago: 0.7, status: "placed", type: "table", online: true, note: true },
    { ago: 0.3, status: "placed", type: branch.orderTypes.includes("car") ? "car" : "pickup", online: true },
    { ago: slow * 1.2, status: "waiting", type: "table", online: true },
    { ago: slow * 0.7, status: "waiting", type: "pickup", online: false },
    { ago: slow * 0.4, status: "waiting", type: branch.orderTypes.includes("car") ? "car" : "table", online: true, note: true },
    { ago: slow * 0.2, status: "waiting", type: "pickup", online: true },
    { ago: slow * 1.5, status: "ready", type: "pickup", online: true },
    { ago: slow * 1.3, status: "ready", type: "pickup", online: false },
  ];
  return live.map((l, i) => ({
    ...order(random, shop, branch, l.type),
    ago: l.ago,
    status: l.status,
    online: l.online,
    customer: shop.customers[i % shop.customers.length],
    note: l.note ? pick(random, shop.notes) : null,
    prep: slow,
    pickup: 0,
    paid: null,
    card: null,
    rating: null,
  }));
}
