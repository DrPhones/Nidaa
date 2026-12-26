import "server-only";
import { cookies } from "next/headers";
import { LANG_COOKIE, isLang, type Lang } from "@/lib/i18n";

/** The language of a customer page: asked for in the address, else chosen earlier, else `fallback` (Arabic, or the order's own). */
export async function customerLang(asked?: string | string[], fallback: Lang = "ar"): Promise<Lang> {
  if (isLang(asked)) return asked;
  const saved = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(saved) ? saved : fallback;
}
