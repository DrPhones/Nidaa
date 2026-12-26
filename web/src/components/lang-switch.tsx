"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { CUSTOMER_TEXT } from "@/lib/customer-text";
import { LANG_COOKIE, dir, type Lang } from "@/lib/i18n";

/** Switches a customer page between Arabic and English, and remembers it for the shop's other pages. */
export function LangSwitch({ lang, className = "" }: { lang: Lang; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const other: Lang = lang === "ar" ? "en" : "ar";
  return (
    <button
      type="button"
      lang={other}
      dir={dir(other)}
      disabled={pending}
      onClick={() => {
        document.cookie = `${LANG_COOKIE}=${other}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
        // An address that asks for a language would win over the choice just made.
        const url = new URL(location.href);
        const asked = url.searchParams.has("lang");
        url.searchParams.delete("lang");
        start(() => (asked ? router.replace(`${url.pathname}${url.search}`, { scroll: false }) : router.refresh()));
      }}
      className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium ${className}`}
    >
      {CUSTOMER_TEXT[lang].otherLanguage}
    </button>
  );
}
