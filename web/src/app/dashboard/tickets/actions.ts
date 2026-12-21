"use server";

import QRCode from "qrcode";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireActive, type ActiveAuth } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { integerField } from "@/lib/digits";
import { listBranches } from "@/server/establishments";
import { appUrl } from "@/server/http";
import { cancelTicket, createTicket, markHandedOver, markReady, ticketInputSchema } from "@/server/tickets";

export type CreateTicketState = {
  ok?: boolean;
  message?: string;
  link?: string;
  qrDataUrl?: string;
  number?: string;
  /** What was typed, given back when the ticket is refused so the cashier fixes it instead of retyping. */
  typed?: { number: string; customerName: string; note: string };
};
export type TicketActionState = { ok?: boolean; message?: string };

/**
 * Owners act on every branch of their establishment; managers and cashiers
 * only on their own branch. Returns the branch to scope the action to
 * (undefined = any branch of the establishment).
 */
async function branchScope(auth: ActiveAuth, requested: string): Promise<{ ok: true; branchId?: string } | { ok: false }> {
  if (auth.active.role === "owner") {
    const branches = await listBranches(getPool(), auth.active.establishmentId);
    return branches.some((b) => b.id === requested) ? { ok: true } : { ok: false };
  }
  return auth.active.branchId === requested ? { ok: true, branchId: auth.active.branchId } : { ok: false };
}

export async function createTicketAction(_: CreateTicketState, formData: FormData): Promise<CreateTicketState> {
  const auth = await requireActive();
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const typed = { number: text("number"), customerName: text("customerName"), note: text("note") };
  const input = ticketInputSchema.safeParse({
    branchId: formData.get("branchId"),
    // «١٢٤» typed on an Arabic keyboard is order 124.
    number: integerField(formData.get("number")),
    customerName: formData.get("customerName"),
    note: formData.get("note"),
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة", typed };
  if (!(await branchScope(auth, input.data.branchId)).ok) return { message: "لا تملك صلاحية على هذا الفرع", typed };

  const result = await createTicket(getPool(), auth.active.establishmentId, input.data, "dashboard");
  if (!result.ok) {
    const message = result.reason === "number_taken" ? "هذا الرقم مستخدم اليوم في هذا الفرع" : "الفرع غير موجود";
    return { message, typed };
  }
  const link = `${appUrl()}/t/${result.ticket.publicToken}`;
  const qrDataUrl = await QRCode.toDataURL(link, { margin: 1, width: 320, errorCorrectionLevel: "M" });
  refresh();
  return { ok: true, link, qrDataUrl, number: result.ticket.number };
}

const transitionSchema = z.object({
  ticketId: z.uuid(),
  branchId: z.uuid(),
  to: z.enum(["ready", "handed_over", "cancelled"]),
});

export async function ticketTransitionAction(_: TicketActionState, formData: FormData): Promise<TicketActionState> {
  const auth = await requireActive();
  const input = transitionSchema.safeParse({
    ticketId: formData.get("ticketId"),
    branchId: formData.get("branchId"),
    to: formData.get("to"),
  });
  if (!input.success) return { message: "طلب غير صحيح" };
  const scope = await branchScope(auth, input.data.branchId);
  if (!scope.ok) return { message: "لا تملك صلاحية على هذا الفرع" };

  const pool = getPool();
  const { establishmentId } = auth.active;
  // The branch filter applies to staff, so a forged ticket id from another branch is "not found".
  const branchFilter = scope.branchId ?? input.data.branchId;
  const result =
    input.data.to === "ready"
      ? await markReady(pool, establishmentId, input.data.ticketId, { branchId: branchFilter })
      : input.data.to === "handed_over"
        ? await markHandedOver(pool, establishmentId, input.data.ticketId, { branchId: branchFilter })
        : await cancelTicket(pool, establishmentId, input.data.ticketId, { branchId: branchFilter });
  refresh();
  if (result.ok) return { ok: true };
  return { message: result.reason === "invalid_state" ? "لا يمكن تغيير حالة هذا الطلب" : "الطلب غير موجود" };
}
