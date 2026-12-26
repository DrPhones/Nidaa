"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

/** Where the menu page keeps the address it was opened with, so a customer at a table goes back to that table's menu. */
export const menuVisitKey = (slug: string) => `menu-visit:${slug}`;

export function BackToMenu({ slug, label }: { slug: string; label: string }) {
  const visit = useSyncExternalStore(
    () => () => {},
    () => sessionStorage.getItem(menuVisitKey(slug)) ?? "",
    () => "",
  );
  return (
    <Link href={`/m/${slug}${/^\?[tb]=[A-Za-z0-9_-]{12,36}$/.test(visit) ? visit : ""}`} className="btn-link inline-flex min-h-11 items-center">
      {label}
    </Link>
  );
}
