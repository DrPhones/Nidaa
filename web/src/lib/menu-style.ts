/**
 * How a shop's menu page looks: one of a few layouts, in a light or dark look.
 * The shop's logo, tagline and colour apply to all of them.
 */

export const MENU_LAYOUTS = ["cards", "list", "photos"] as const;
export type MenuLayout = (typeof MENU_LAYOUTS)[number];

export const MENU_THEMES = ["light", "dark"] as const;
export type MenuTheme = (typeof MENU_THEMES)[number];

export type MenuStyle = { layout: MenuLayout; theme: MenuTheme };

export const DEFAULT_MENU_STYLE: MenuStyle = { layout: "cards", theme: "light" };

export const MENU_LAYOUT_LABELS: Record<MenuLayout, { name: string; hint: string }> = {
  cards: { name: "بطاقات", hint: "بطاقة لكل صنف مع صورة صغيرة. يناسب أغلب المنيوهات." },
  list: { name: "قائمة كلاسيكية", hint: "أسطر هادئة كالمنيو المطبوع. يناسب المنيو الطويل أو بلا صور." },
  photos: { name: "شبكة صور", hint: "صورة كبيرة لكل صنف. الأجمل حين تكون للأصناف صور." },
};

export const MENU_THEME_LABELS: Record<MenuTheme, string> = { light: "فاتح", dark: "داكن" };

export function isMenuLayout(value: unknown): value is MenuLayout {
  return typeof value === "string" && (MENU_LAYOUTS as readonly string[]).includes(value);
}

export function isMenuTheme(value: unknown): value is MenuTheme {
  return typeof value === "string" && (MENU_THEMES as readonly string[]).includes(value);
}
