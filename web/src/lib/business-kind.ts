/**
 * What a shop makes. Every feature works for every kind; the kind only picks
 * the words on screen and sensible starting settings, so a bakery is not asked
 * about its "kitchen" and a cafe starts with car pickup on.
 */
export const BUSINESS_KINDS = ["restaurant", "cafe", "bakery", "juice", "sweets", "other"] as const;
export type BusinessKind = (typeof BUSINESS_KINDS)[number];
export type OrderType = "pickup" | "table" | "car";
export const ORDER_TYPES = ["pickup", "table", "car"] as const satisfies readonly OrderType[];

type Words = {
  /** The kind itself, in the owner's list. */
  name: string;
  /** Who prepares the order: the name of the preparation screen. */
  station: { ar: string; en: string };
  /** What the shop's list is called. */
  menu: { ar: string; en: string };
  /** One thing on it, in the owner's forms. */
  item: string;
  /** Order types a new branch starts with. */
  orderTypes: OrderType[];
  /** Sections offered to an empty menu. */
  sections: string[];
};

export const BUSINESS: Record<BusinessKind, Words> = {
  restaurant: {
    name: "مطعم",
    station: { ar: "المطبخ", en: "Kitchen" },
    menu: { ar: "المنيو", en: "Menu" },
    item: "طبق",
    orderTypes: ["pickup", "table"],
    sections: ["المقبلات", "الأطباق الرئيسية", "المشويات", "المشروبات", "الحلى"],
  },
  cafe: {
    name: "كوفي",
    station: { ar: "البار", en: "Bar" },
    menu: { ar: "المنيو", en: "Menu" },
    item: "صنف",
    orderTypes: ["pickup", "table", "car"],
    sections: ["قهوة ساخنة", "قهوة باردة", "قهوة مختصة", "بدون قهوة", "حلى ومخبوزات"],
  },
  bakery: {
    name: "مخبز",
    station: { ar: "التجهيز", en: "Preparation" },
    menu: { ar: "قائمة المخبز", en: "Our list" },
    item: "صنف",
    orderTypes: ["pickup", "car"],
    sections: ["خبز", "معجنات", "فطائر", "مشروبات"],
  },
  juice: {
    name: "عصائر",
    station: { ar: "التحضير", en: "Preparation" },
    menu: { ar: "المنيو", en: "Menu" },
    item: "عصير",
    orderTypes: ["pickup", "car"],
    sections: ["عصائر طازجة", "كوكتيلات", "سموذي", "آيس كريم"],
  },
  sweets: {
    name: "حلويات",
    station: { ar: "التجهيز", en: "Preparation" },
    menu: { ar: "قائمة الحلويات", en: "Our list" },
    item: "صنف",
    orderTypes: ["pickup", "car"],
    sections: ["كيك", "شرقي", "غربي", "بوكسات الهدايا"],
  },
  other: {
    name: "نشاط آخر يجهّز طلبات",
    station: { ar: "التجهيز", en: "Preparation" },
    menu: { ar: "القائمة", en: "Our list" },
    item: "صنف",
    orderTypes: ["pickup"],
    sections: [],
  },
};

export function isBusinessKind(value: unknown): value is BusinessKind {
  return typeof value === "string" && (BUSINESS_KINDS as readonly string[]).includes(value);
}

export const ORDER_TYPE_NAME: Record<OrderType, { ar: string; en: string }> = {
  pickup: { ar: "استلام من الفرع", en: "Pick up" },
  table: { ar: "على الطاولة", en: "At my table" },
  car: { ar: "للسيارة", en: "To my car" },
};
