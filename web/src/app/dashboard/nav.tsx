"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { MemberRole } from "@/server/auth/sessions";
import { PRIMARY, linksFor } from "./nav-links";

function useCurrent(): (href: string) => boolean {
  const path = usePathname();
  return (href) => (href === "/dashboard" ? path === href : path === href || path.startsWith(`${href}/`));
}

function Groups({ role, onFollow }: { role: MemberRole; onFollow?: () => void }) {
  const current = useCurrent();
  return (
    <div className="flex flex-col gap-5">
      {linksFor(role).map((group) => (
        <div key={group.name} className="flex flex-col gap-1">
          <h2 className="px-3 text-sm text-zinc-600">{group.name}</h2>
          <ul>
            {group.links.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  onClick={onFollow}
                  aria-current={current(link.href) ? "page" : undefined}
                  className={`flex min-h-11 items-center rounded-lg px-3 font-medium ${current(link.href) ? "bg-brand text-white" : "text-zinc-800 hover:bg-zinc-100"}`}
                >
                  {link.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function SideNav({ role }: { role: MemberRole }) {
  return (
    <nav aria-label="لوحة التحكم" className="hidden lg:block">
      <Groups role={role} />
    </nav>
  );
}

/** On a phone: the few pages used all day along the bottom, everything else in a sheet. */
export function BottomNav({ role }: { role: MemberRole }) {
  const current = useCurrent();
  const path = usePathname();
  const sheet = useRef<HTMLDialogElement>(null);
  const primary = PRIMARY.flatMap((href) => linksFor(role).flatMap((g) => g.links.filter((l) => l.href === href)));
  const elsewhere = !primary.some((l) => current(l.href));
  useEffect(() => {
    sheet.current?.close();
  }, [path]);
  const tab = "flex min-h-14 flex-1 items-center justify-center px-1 text-center text-sm font-medium";
  return (
    <>
      <nav aria-label="تنقل سريع" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
        {primary.map((link) => (
          <Link key={link.href} href={link.href} aria-current={current(link.href) ? "page" : undefined} className={`${tab} ${current(link.href) ? "font-bold text-brand" : "text-zinc-700"}`}>
            {link.name === "المتوفر والنافد" ? "المتوفر" : link.name}
          </Link>
        ))}
        <button type="button" onClick={() => sheet.current?.showModal()} className={`${tab} ${elsewhere ? "font-bold text-brand" : "text-zinc-700"}`}>
          المزيد
        </button>
      </nav>
      <dialog
        ref={sheet}
        aria-label="كل الصفحات"
        onClick={(e) => {
          if (e.target === e.currentTarget) sheet.current?.close();
        }}
        className="sheet mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-4 text-zinc-900 backdrop:bg-black/50 lg:hidden"
      >
        <Groups role={role} onFollow={() => sheet.current?.close()} />
        <button type="button" onClick={() => sheet.current?.close()} className="btn-secondary mt-4 w-full">
          إغلاق
        </button>
      </dialog>
    </>
  );
}
