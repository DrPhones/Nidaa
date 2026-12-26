import type { BusinessKind, OrderType } from "@/lib/business-kind";
import type { MenuStyle } from "@/lib/menu-style";
import type { Allergen, Badge } from "../menu";

/**
 * The two shops made for showing the product. Everything here is invented, and
 * the names say so. Restaurant and cafe differ in what really differs between
 * them: how food is cooked and what comes with it, against milk, sugar and
 * roast; points on the bill against a stamp per cup; tables against cars.
 */

type Named = { ar: string; en: string };
export type DemoGroup = Named & { required: boolean; max: number; choices: (Named & { price?: string })[] };
export type DemoItem = Named & {
  key: string;
  price: string;
  about?: Named;
  calories?: number;
  badges?: Badge[];
  allergens?: Allergen[];
  sizes?: (Named & { price: string })[];
  groups?: DemoGroup[];
  addons?: (Named & { price: string })[];
  /** How often it is ordered in the made-up history, 1 to 10. */
  weight: number;
};
export type DemoShop = {
  slug: string;
  kind: BusinessKind;
  name: string;
  tagline: string;
  color: string;
  style: MenuStyle;
  branches: { key: string; name: string; district: string; city: string; orderTypes: OrderType[]; prepMinutes: number; tables: string[] }[];
  loyalty: { kind: "stamps" | "points"; required: number; pointsPerRiyal: string; reward: string };
  promo: { code: string; kind: "percent" | "amount"; value: string; minTotal: string; maxDiscount: string | null };
  sections: (Named & { key: string; items: DemoItem[] })[];
  customers: string[];
  cars: string[];
  notes: string[];
  comments: { stars: number; text: string }[];
};

const doneness: DemoGroup = {
  ar: "درجة الاستواء", en: "How cooked", required: true, max: 1,
  choices: [{ ar: "وسط", en: "Medium" }, { ar: "وسط مستوٍ", en: "Medium well" }, { ar: "مستوٍ تماماً", en: "Well done" }],
};
const side: DemoGroup = {
  ar: "الطبق الجانبي", en: "Side", required: true, max: 1,
  choices: [{ ar: "أرز أبيض", en: "White rice" }, { ar: "بطاطس مقلية", en: "Fries" }, { ar: "سلطة خضراء", en: "Green salad" }, { ar: "أرز بخاري", en: "Bukhari rice", price: "3.00" }],
};
const spice: DemoGroup = { ar: "الحرارة", en: "Spice", required: false, max: 1, choices: [{ ar: "عادي", en: "Mild" }, { ar: "حار", en: "Hot" }, { ar: "حار جداً", en: "Extra hot" }] };
const milk: DemoGroup = {
  ar: "نوع الحليب", en: "Milk", required: true, max: 1,
  choices: [{ ar: "كامل الدسم", en: "Whole" }, { ar: "قليل الدسم", en: "Low fat" }, { ar: "شوفان", en: "Oat", price: "3.00" }, { ar: "لوز", en: "Almond", price: "3.00" }],
};
const sugar: DemoGroup = { ar: "السكر", en: "Sugar", required: false, max: 1, choices: [{ ar: "بدون سكر", en: "None" }, { ar: "خفيف", en: "Light" }, { ar: "عادي", en: "Regular" }] };
const roast: DemoGroup = { ar: "المحصول", en: "Beans", required: true, max: 1, choices: [{ ar: "إثيوبي", en: "Ethiopian" }, { ar: "كولومبي", en: "Colombian" }, { ar: "يمني", en: "Yemeni", price: "4.00" }] };
const shot = { ar: "شوت إضافي", en: "Extra shot", price: "4.00" };
const syrups = [{ ar: "فانيلا", en: "Vanilla", price: "3.00" }, { ar: "كراميل", en: "Caramel", price: "3.00" }, { ar: "بندق", en: "Hazelnut", price: "3.00" }];

export const DEMO_RESTAURANT: DemoShop = {
  slug: "demo-restaurant",
  kind: "restaurant",
  name: "مطعم المذاق التجريبي",
  tagline: "مشويات على الفحم وأطباق البيت",
  color: "#9a3412",
  style: { layout: "cards", theme: "light" },
  branches: [
    { key: "main", name: "فرع العليا", district: "العليا", city: "الرياض", orderTypes: ["pickup", "table"], prepMinutes: 20, tables: [...Array.from({ length: 12 }, (_, i) => String(i + 1)), "عائلات 1", "عائلات 2"] },
    { key: "second", name: "فرع النخيل", district: "النخيل", city: "الرياض", orderTypes: ["pickup", "table", "car"], prepMinutes: 20, tables: Array.from({ length: 8 }, (_, i) => String(i + 1)) },
  ],
  loyalty: { kind: "points", required: 500, pointsPerRiyal: "1", reward: "طبق مقبلات مجاناً" },
  promo: { code: "AHLAN15", kind: "percent", value: "15", minTotal: "60.00", maxDiscount: "25.00" },
  sections: [
    { key: "starters", ar: "المقبلات", en: "Starters", items: [
      { key: "hummus", ar: "حمص بالطحينة", en: "Hummus", price: "16.00", calories: 290, allergens: ["sesame"], badges: ["vegetarian"], about: { ar: "حمص ناعم بزيت زيتون، مع خبز طازج.", en: "Smooth hummus with olive oil and fresh bread." }, addons: [{ ar: "لحم مفروم", en: "Minced meat", price: "9.00" }], weight: 7 },
      { key: "mutabbal", ar: "متبل باذنجان", en: "Mutabbal", price: "16.00", calories: 210, allergens: ["sesame", "dairy"], badges: ["vegetarian"], about: { ar: "باذنجان مشوي على الفحم مع طحينة ولبن.", en: "Char-grilled aubergine with tahini and yoghurt." }, weight: 4 },
      { key: "fattoush", ar: "فتوش", en: "Fattoush", price: "19.00", calories: 180, allergens: ["gluten"], badges: ["vegetarian"], about: { ar: "خضار مقرمشة ودبس رمان وخبز محمّص.", en: "Crisp vegetables, pomegranate molasses, toasted bread." }, weight: 6 },
      { key: "lentil", ar: "شوربة عدس", en: "Lentil soup", price: "14.00", calories: 160, about: { ar: "تقدّم مع ليمون وخبز محمّص.", en: "Served with lemon and toasted bread." }, weight: 5 },
      { key: "sambusa", ar: "سمبوسة لحم (4 حبات)", en: "Meat sambusa (4)", price: "18.00", calories: 420, allergens: ["gluten"], weight: 4 },
    ] },
    { key: "grills", ar: "المشويات", en: "Charcoal grill", items: [
      { key: "mixed", ar: "مشاوي مشكّلة", en: "Mixed grill", price: "62.00", calories: 940, badges: ["popular"], about: { ar: "كباب وشيش طاووق وأوصال، مع خبز وثوم.", en: "Kebab, shish tawook and lamb cubes with bread and garlic sauce." }, sizes: [{ ar: "لشخصين", en: "For two", price: "115.00" }], groups: [side, spice], weight: 10 },
      { key: "tawook", ar: "شيش طاووق", en: "Shish tawook", price: "38.00", calories: 610, allergens: ["dairy"], about: { ar: "دجاج متبّل بالزبادي والليمون.", en: "Chicken marinated in yoghurt and lemon." }, groups: [side, spice], addons: [{ ar: "سيخ إضافي", en: "Extra skewer", price: "12.00" }], weight: 9 },
      { key: "kebab", ar: "كباب لحم", en: "Lamb kebab", price: "44.00", calories: 720, about: { ar: "لحم غنم مفروم بالبقدونس والبصل.", en: "Minced lamb with parsley and onion." }, groups: [side, spice], addons: [{ ar: "سيخ إضافي", en: "Extra skewer", price: "14.00" }], weight: 8 },
      { key: "steak", ar: "ستيك ريب آي", en: "Rib-eye steak", price: "98.00", calories: 860, badges: ["signature"], about: { ar: "300 جرام على الفحم مع صوص الفلفل.", en: "300 g over charcoal with pepper sauce." }, groups: [doneness, side], weight: 3 },
      { key: "wings", ar: "أجنحة مشوية", en: "Grilled wings", price: "29.00", calories: 540, badges: ["spicy"], groups: [spice], weight: 5 },
    ] },
    { key: "mains", ar: "الأطباق الرئيسية", en: "Mains", items: [
      { key: "kabsa", ar: "كبسة دجاج", en: "Chicken kabsa", price: "32.00", calories: 780, badges: ["popular"], allergens: ["nuts"], about: { ar: "أرز بالبهارات مع نصف دجاجة ولوز محمّص.", en: "Spiced rice with half a chicken and toasted almonds." }, sizes: [{ ar: "دجاجة كاملة", en: "Whole chicken", price: "58.00" }], addons: [{ ar: "دقوس إضافي", en: "Extra daqoos", price: "2.00" }], weight: 9 },
      { key: "mandi", ar: "مندي لحم", en: "Lamb mandi", price: "56.00", calories: 890, badges: ["signature"], about: { ar: "لحم غنم مطهو ببطء على أرز مدخّن.", en: "Slow-cooked lamb over smoked rice." }, weight: 6 },
      { key: "burger", ar: "برجر لحم مشوي", en: "Grilled beef burger", price: "36.00", calories: 820, allergens: ["gluten", "dairy", "eggs"], groups: [doneness], addons: [{ ar: "جبنة إضافية", en: "Extra cheese", price: "4.00" }, { ar: "شريحة لحم إضافية", en: "Extra patty", price: "14.00" }], weight: 6 },
      { key: "pasta", ar: "باستا الفطر بالكريمة", en: "Creamy mushroom pasta", price: "39.00", calories: 710, allergens: ["gluten", "dairy"], badges: ["vegetarian", "new"], weight: 3 },
    ] },
    { key: "drinks", ar: "المشروبات", en: "Drinks", items: [
      { key: "lemonmint", ar: "ليمون نعناع", en: "Lemon mint", price: "14.00", calories: 120, sizes: [{ ar: "إبريق", en: "Jug", price: "34.00" }], groups: [sugar], weight: 8 },
      { key: "orange", ar: "عصير برتقال طازج", en: "Fresh orange juice", price: "15.00", calories: 140, weight: 4 },
      { key: "soft", ar: "مشروب غازي", en: "Soft drink", price: "6.00", calories: 140, groups: [{ ar: "النوع", en: "Which one", required: true, max: 1, choices: [{ ar: "كولا", en: "Cola" }, { ar: "كولا بدون سكر", en: "Sugar-free cola" }, { ar: "ليمون", en: "Lemon" }] }], weight: 8 },
      { key: "laban", ar: "لبن عيران", en: "Ayran", price: "8.00", calories: 90, allergens: ["dairy"], weight: 5 },
    ] },
    { key: "desserts", ar: "الحلى", en: "Desserts", items: [
      { key: "kunafa", ar: "كنافة بالجبن", en: "Cheese kunafa", price: "26.00", calories: 560, badges: ["popular"], allergens: ["gluten", "dairy", "nuts"], weight: 6 },
      { key: "umali", ar: "أم علي", en: "Umm Ali", price: "22.00", calories: 480, allergens: ["gluten", "dairy", "nuts"], weight: 3 },
    ] },
  ],
  customers: ["سارة", "فهد", "نورة", "عبدالله", "ريم", "خالد", "هند", "ماجد", "لمى", "تركي", "أمل", "يوسف"],
  cars: ["كامري بيضاء، ر س 4821", "تاهو سوداء", "سوناتا فضية"],
  notes: ["بدون بصل لو سمحت", "الصوص على جنب", "معنا أطفال، نحتاج كرسي", "بدون ملح زيادة"],
  comments: [
    { stars: 5, text: "المشاوي ممتازة ووصلني التنبيه قبل ما أقوم من الطاولة." },
    { stars: 5, text: "طلبنا من الطاولة بدون ما ننتظر أحد." },
    { stars: 4, text: "الأكل لذيذ، بس الموقف زحمة." },
    { stars: 3, text: "الطعم حلو لكن الطلب تأخر شوي وقت العشاء." },
    { stars: 5, text: "الكبسة مضبوطة والكمية كافية." },
  ],
};

export const DEMO_CAFE: DemoShop = {
  slug: "demo-cafe",
  kind: "cafe",
  name: "كوفي الركن التجريبي",
  tagline: "قهوة مختصة ومخبوزات كل صباح",
  color: "#1f5f4a",
  style: { layout: "cards", theme: "light" },
  branches: [
    { key: "main", name: "فرع الملقا", district: "الملقا", city: "الرياض", orderTypes: ["pickup", "table", "car"], prepMinutes: 7, tables: [...Array.from({ length: 8 }, (_, i) => String(i + 1)), "خارجية 1", "خارجية 2"] },
  ],
  loyalty: { kind: "stamps", required: 6, pointsPerRiyal: "1", reward: "قهوة مجاناً" },
  promo: { code: "SABAH5", kind: "amount", value: "5", minTotal: "25.00", maxDiscount: null },
  sections: [
    { key: "hot", ar: "قهوة ساخنة", en: "Hot coffee", items: [
      { key: "latte", ar: "لاتيه", en: "Latte", price: "17.00", calories: 190, badges: ["popular"], allergens: ["dairy"], sizes: [{ ar: "كبير", en: "Large", price: "21.00" }], groups: [milk, sugar], addons: [shot, ...syrups], weight: 10 },
      { key: "flatwhite", ar: "فلات وايت", en: "Flat white", price: "16.00", calories: 150, allergens: ["dairy"], groups: [milk], addons: [shot], weight: 8 },
      { key: "cappuccino", ar: "كابتشينو", en: "Cappuccino", price: "16.00", calories: 140, allergens: ["dairy"], sizes: [{ ar: "كبير", en: "Large", price: "20.00" }], groups: [milk, sugar], addons: [shot], weight: 7 },
      { key: "cortado", ar: "كورتادو", en: "Cortado", price: "15.00", calories: 90, allergens: ["dairy"], groups: [milk], weight: 5 },
      { key: "espresso", ar: "إسبريسو", en: "Espresso", price: "10.00", calories: 5, sizes: [{ ar: "دبل", en: "Double", price: "13.00" }], weight: 4 },
    ] },
    { key: "filter", ar: "قهوة مختصة", en: "Speciality coffee", items: [
      { key: "v60", ar: "V60", en: "V60", price: "20.00", calories: 5, badges: ["signature"], about: { ar: "تقطير يدوي، يجهز في 5 دقائق تقريباً.", en: "Hand-poured, about 5 minutes." }, groups: [roast], weight: 7 },
      { key: "today", ar: "قهوة اليوم", en: "Coffee of the day", price: "12.00", calories: 5, sizes: [{ ar: "كبير", en: "Large", price: "15.00" }], weight: 8 },
      { key: "saudi", ar: "قهوة سعودية (دلة)", en: "Saudi coffee (pot)", price: "28.00", calories: 15, about: { ar: "بالهيل والزعفران، مع تمر.", en: "With cardamom and saffron, served with dates." }, weight: 4 },
    ] },
    { key: "cold", ar: "باردة", en: "Cold drinks", items: [
      { key: "icedlatte", ar: "آيس لاتيه", en: "Iced latte", price: "19.00", calories: 170, badges: ["popular"], allergens: ["dairy"], sizes: [{ ar: "كبير", en: "Large", price: "23.00" }], groups: [milk, sugar], addons: [shot, ...syrups], weight: 10 },
      { key: "spanish", ar: "سبانش لاتيه بارد", en: "Iced Spanish latte", price: "21.00", calories: 280, allergens: ["dairy"], groups: [milk], addons: [shot], weight: 9 },
      { key: "coldbrew", ar: "كولد برو", en: "Cold brew", price: "18.00", calories: 10, about: { ar: "منقوع 16 ساعة.", en: "Steeped for 16 hours." }, weight: 5 },
      { key: "matcha", ar: "ماتشا لاتيه بارد", en: "Iced matcha latte", price: "22.00", calories: 210, badges: ["new"], allergens: ["dairy"], groups: [milk, sugar], weight: 6 },
      { key: "peachtea", ar: "شاي مثلج بالخوخ", en: "Peach iced tea", price: "16.00", calories: 110, groups: [sugar], weight: 4 },
    ] },
    { key: "bakery", ar: "حلى ومخبوزات", en: "Bakery and sweets", items: [
      { key: "croissant", ar: "كرواسون زبدة", en: "Butter croissant", price: "12.00", calories: 310, allergens: ["gluten", "dairy", "eggs"], groups: [{ ar: "التقديم", en: "Serve it", required: true, max: 1, choices: [{ ar: "مسخّن", en: "Warm" }, { ar: "كما هو", en: "As it is" }] }], addons: [{ ar: "جبنة", en: "Cheese", price: "4.00" }], weight: 8 },
      { key: "cheesecake", ar: "تشيز كيك", en: "Cheesecake", price: "24.00", calories: 430, allergens: ["gluten", "dairy", "eggs"], groups: [{ ar: "الصوص", en: "Sauce", required: false, max: 1, choices: [{ ar: "توت", en: "Berry" }, { ar: "كراميل", en: "Caramel" }] }], weight: 6 },
      { key: "cookie", ar: "كوكيز الشوكولاتة", en: "Chocolate chip cookie", price: "10.00", calories: 260, allergens: ["gluten", "dairy", "eggs"], badges: ["popular"], weight: 7 },
      { key: "datecake", ar: "كيكة التمر", en: "Date cake", price: "20.00", calories: 380, badges: ["seasonal"], allergens: ["gluten", "dairy", "eggs", "nuts"], weight: 4 },
    ] },
  ],
  customers: ["عبير", "سلمان", "جود", "راكان", "شهد", "بندر", "دانة", "مشعل", "العنود", "ناصر", "رغد", "زياد"],
  cars: ["يارس حمراء، ب ح 713", "لاندكروزر بيضاء", "إلنترا رمادية"],
  notes: ["الحليب مو حار مرة", "أكتبوا الاسم على الكوب", "ثلج قليل"],
  comments: [
    { stars: 5, text: "طلبت من السيارة وطلعوها لي بدون ما أنزل." },
    { stars: 5, text: "أفضل فلات وايت، والبطاقة تحسب لحالها." },
    { stars: 4, text: "القهوة ممتازة والمكان صغير شوي." },
    { stars: 5, text: "التنبيه وصلني وأنا في المكتب، نزلت وخذيتها جاهزة." },
    { stars: 2, text: "الكرواسون وصلني بارد وأنا طالبه مسخّن." },
  ],
};

export const DEMO_SHOPS = { restaurant: DEMO_RESTAURANT, cafe: DEMO_CAFE } as const;
export type DemoKey = keyof typeof DEMO_SHOPS;
