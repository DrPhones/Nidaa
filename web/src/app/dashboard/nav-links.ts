import type { MemberRole } from "@/server/auth/sessions";

export type NavLink = { href: string; name: string; roles: MemberRole[] };
export type NavGroup = { name: string; links: NavLink[] };

const ALL: MemberRole[] = ["owner", "branch_manager", "cashier"];
const RUN: MemberRole[] = ["owner", "branch_manager"];
const OWNER: MemberRole[] = ["owner"];

/** Every dashboard page, grouped by what a person comes to do. Each page checks the role again itself. */
export const NAV: NavGroup[] = [
  {
    name: "التشغيل",
    links: [
      { href: "/dashboard", name: "اليوم", roles: ALL },
      { href: "/dashboard/tickets", name: "الطلبات", roles: ALL },
      { href: "/dashboard/stock", name: "المتوفر والنافد", roles: ALL },
      { href: "/dashboard/loyalty", name: "بطاقات العملاء", roles: ALL },
    ],
  },
  {
    name: "المنيو والفرع",
    links: [
      { href: "/dashboard/menu", name: "المنيو", roles: OWNER },
      { href: "/dashboard/ordering", name: "الطلب من الجوال", roles: RUN },
      { href: "/dashboard/tables", name: "الطاولات", roles: RUN },
      { href: "/dashboard/screens", name: "الشاشات", roles: RUN },
      { href: "/dashboard/brand", name: "الهوية والشكل", roles: OWNER },
    ],
  },
  {
    name: "النمو",
    links: [
      { href: "/dashboard/reports", name: "التقارير", roles: RUN },
      { href: "/dashboard/promos", name: "أكواد الخصم", roles: OWNER },
      { href: "/dashboard/messages", name: "رسائل العملاء", roles: OWNER },
    ],
  },
  {
    name: "الإدارة",
    links: [
      { href: "/dashboard/team", name: "الفريق والفروع", roles: RUN },
      { href: "/dashboard/api-keys", name: "الربط مع الكاشير", roles: OWNER },
      { href: "/dashboard/audit", name: "سجل العمليات", roles: OWNER },
      { href: "/dashboard/settings", name: "إعدادات المنشأة", roles: OWNER },
    ],
  },
];

/** What stays in reach of the thumb on a phone; the rest is behind «المزيد». */
export const PRIMARY = ["/dashboard", "/dashboard/tickets", "/dashboard/stock", "/dashboard/menu"];

export function linksFor(role: MemberRole): NavGroup[] {
  return NAV.map((group) => ({ ...group, links: group.links.filter((link) => link.roles.includes(role)) })).filter((group) => group.links.length > 0);
}
