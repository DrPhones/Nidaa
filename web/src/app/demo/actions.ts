"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { createSession, setActiveEstablishment } from "@/server/auth/sessions";
import { getAuth, requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { DEMO_SHOPS, type DemoKey } from "@/server/demo/data";
import { demoUser, mayEnterDemo, resetDemo } from "@/server/demo/seed";
import { writeSessionCookie } from "@/server/session-cookie";
import { currentVisitor } from "@/server/visitor";

const entry = z.object({ shop: z.enum(["restaurant", "cafe"]), role: z.enum(["owner", "cashier"]) });

/**
 * Opens a demo shop's dashboard with one press. A person already signed in to
 * their own shop is not signed out behind their back: they are told instead.
 */
export async function enterDemoAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const input = entry.safeParse({ shop: formData.get("shop"), role: formData.get("role") });
  if (!input.success) return { message: "اختر نسخة العرض" };
  const auth = await getAuth();
  if (auth && !(auth.memberships.length > 0 && auth.memberships.every((m) => m.isDemo))) {
    return { message: "أنت داخل بحسابك. اخرج منه أولاً، أو افتح العرض في نافذة خاصة." };
  }
  const pool = getPool();
  await resetDemo(pool, input.data.shop, { onlyIfStale: true });
  if (!(await mayEnterDemo(pool, input.data.shop, await currentVisitor()))) return { message: "دخلت مرات كثيرة. حاول بعد عشر دقائق." };
  const user = await demoUser(pool, input.data.shop, input.data.role);
  if (!user) return { message: "نسخة العرض غير متاحة الآن. حاول بعد قليل." };
  const session = await createSession(pool, user.userId);
  await setActiveEstablishment(pool, session.token, user.establishmentId);
  await writeSessionCookie(session.token, session.expiresAt);
  redirect(input.data.role === "owner" ? "/dashboard" : "/dashboard/tickets");
}

export async function resetDemoAction(): Promise<ActionState> {
  const { active } = await requireActive();
  const key = (Object.keys(DEMO_SHOPS) as DemoKey[]).find((k) => DEMO_SHOPS[k].slug === active.establishmentSlug);
  if (!active.isDemo || !key) return { message: "هذه ليست نسخة عرض" };
  // Rewriting a month of orders is real work: once a minute is enough for a showing.
  if (!(await resetDemo(getPool(), key, { minGapSeconds: 60 }))) return { message: "أُعيد ضبطها قبل لحظات. حاول بعد دقيقة." };
  refresh();
  return { ok: true, message: "رجعت نسخة العرض لبدايتها." };
}
