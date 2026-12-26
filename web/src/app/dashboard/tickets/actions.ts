"use server";

import QRCode from "qrcode";
import { refresh } from "next/cache";
import { z } from "zod";
import { blockedReason, mayUseBranch, requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { integerField, normalizeDecimalInput } from "@/lib/digits";
import { REJECT_REASONS } from "@/lib/reasons";
import { pauseOrders } from "@/server/branch-settings";
import { appUrl } from "@/server/http";
import { acceptOrder, setPaid } from "@/server/orders";
import { finishCall } from "@/server/tables";
import { cancelTicket, createTicket, markHandedOver, markReady, ticketInputSchema } from "@/server/tickets";

export type CreateTicketState = {
  ok?: boolean;
  message?: string;
  link?: string;
  qrDataUrl?: string;
  number?: string;
  ticketId?: string;
  /** What was typed, given back when the ticket is refused so the cashier fixes it instead of retyping. */
  typed?: { number: string; customerName: string; note: string; total: string };
};
export type TicketActionState = { ok?: boolean; message?: string };

const refusal = { message: "لا تملك صلاحية على هذا الفرع" };

export async function createTicketAction(_: CreateTicketState, formData: FormData): Promise<CreateTicketState> {
  const auth = await requireActive();
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const typed = { number: text("number"), customerName: text("customerName"), note: text("note"), total: text("total") };
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked, typed };
  const input = ticketInputSchema.safeParse({
    branchId: formData.get("branchId"),
    // «١٢٤» typed on an Arabic keyboard is order 124.
    number: integerField(formData.get("number")),
    customerName: formData.get("customerName"),
    note: formData.get("note"),
    total: normalizeDecimalInput(typed.total),
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة", typed };
  if (!(await mayUseBranch(auth, input.data.branchId))) return { ...refusal, typed };

  const result = await createTicket(getPool(), auth.active.establishmentId, input.data, "dashboard");
  if (!result.ok) {
    const message = result.reason === "number_taken" ? "هذا الرقم مستخدم اليوم في هذا الفرع" : "الفرع غير موجود";
    return { message, typed };
  }
  const link = `${appUrl()}/t/${result.ticket.publicToken}`;
  const qrDataUrl = await QRCode.toDataURL(link, { margin: 1, width: 320, errorCorrectionLevel: "M" });
  refresh();
  return { ok: true, link, qrDataUrl, number: result.ticket.number, ticketId: result.ticket.id };
}

const moveSchema = z.object({
  ticketId: z.uuid(),
  branchId: z.uuid(),
  to: z.enum(["accept", "ready", "handed_over", "cancelled", "cash", "card", "unpaid"]),
  reason: z.enum(REJECT_REASONS).nullish(),
});

/** Every button on an order's card. The branch filter applies to everyone, so a forged id from another branch is "not found". */
export async function ticketTransitionAction(_: TicketActionState, formData: FormData): Promise<TicketActionState> {
  const auth = await requireActive();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const input = moveSchema.safeParse({ ticketId: formData.get("ticketId"), branchId: formData.get("branchId"), to: formData.get("to"), reason: formData.get("reason") });
  if (!input.success) return { message: "طلب غير صحيح" };
  const { ticketId, branchId, to, reason } = input.data;
  if (!(await mayUseBranch(auth, branchId))) return refusal;

  const pool = getPool();
  const { establishmentId } = auth.active;
  const scope = { branchId };
  if (to === "cash" || to === "card" || to === "unpaid") {
    const saved = await setPaid(pool, establishmentId, ticketId, to === "unpaid" ? null : to, scope, auth.userId);
    refresh();
    return saved ? { ok: true } : { message: "لا يمكن تغيير الدفع لهذا الطلب" };
  }
  const result =
    to === "accept"
      ? await acceptOrder(pool, establishmentId, ticketId, scope)
      : to === "ready"
        ? await markReady(pool, establishmentId, ticketId, scope)
        : to === "handed_over"
          ? await markHandedOver(pool, establishmentId, ticketId, scope)
          : await cancelTicket(pool, establishmentId, ticketId, scope, reason ?? null);
  refresh();
  if (result.ok) return { ok: true };
  return { message: result.reason === "invalid_state" ? "تغيّرت حالة هذا الطلب، حدّثنا القائمة" : "الطلب غير موجود" };
}

export async function finishCallAction(_: TicketActionState, formData: FormData): Promise<TicketActionState> {
  const auth = await requireActive();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const input = z.object({ callId: z.uuid(), branchId: z.uuid() }).safeParse({ callId: formData.get("callId"), branchId: formData.get("branchId") });
  if (!input.success || !(await mayUseBranch(auth, input.data.branchId))) return refusal;
  await finishCall(getPool(), auth.active.establishmentId, input.data.branchId, input.data.callId);
  refresh();
  return { ok: true };
}

/** The kitchen is full: stops new orders from phones for a while. Any member of the branch may, because it cannot wait for the owner. */
export async function pauseOrdersAction(_: TicketActionState, formData: FormData): Promise<TicketActionState> {
  const auth = await requireActive();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const input = z.object({ branchId: z.uuid(), minutes: z.enum(["0", "20", "60", "720"]) }).safeParse({ branchId: formData.get("branchId"), minutes: formData.get("minutes") });
  if (!input.success || !(await mayUseBranch(auth, input.data.branchId))) return refusal;
  await pauseOrders(getPool(), auth.active.establishmentId, input.data.branchId, Number(input.data.minutes) || null);
  refresh();
  return { ok: true };
}
