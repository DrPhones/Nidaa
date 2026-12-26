import type { Lang } from "./i18n";

/** Why the shop could not take an order. Staff pick one; the customer reads it in their own language. */
export const REJECT_REASONS = ["نفد صنف من طلبك", "الطلبات كثيرة الآن", "نقفل بعد قليل", "لم نتمكن من التحقق من الطلب"] as const;
/** Written by the hourly job, not by a person. */
export const UNANSWERED_REASON = "لم يرد المحل على الطلب";

const EN: Record<string, string> = {
  "نفد صنف من طلبك": "Something you ordered has sold out",
  "الطلبات كثيرة الآن": "Too many orders right now",
  "نقفل بعد قليل": "We are closing soon",
  "لم نتمكن من التحقق من الطلب": "We could not confirm the order",
  [UNANSWERED_REASON]: "The shop did not answer the order",
};

export const reasonIn = (lang: Lang, reason: string) => (lang === "en" ? (EN[reason] ?? reason) : reason);
