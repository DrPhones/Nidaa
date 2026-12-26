"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { integerField } from "@/lib/digits";
import { blockedReason, mayUseBranch, requireManager, type ActiveAuth } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { MAX_TABLES, addTables, removeTable, renameTable } from "@/server/tables";

const gone: ActionState = { message: "لا تملك صلاحية على هذا الفرع" };
const label = z.string().trim().min(1, "اكتب اسم الطاولة").max(20, "اسم الطاولة حتى 20 حرفاً");

async function branchOf(auth: ActiveAuth, formData: FormData): Promise<string | null> {
  const id = z.uuid().safeParse(formData.get("branchId"));
  return id.success && (await mayUseBranch(auth, id.data)) ? id.data : null;
}

/** «من 1 إلى 20»: the usual case, all the shop's tables in one press. */
export async function addTableRangeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireManager();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const branchId = await branchOf(auth, formData);
  if (!branchId) return gone;
  const from = Number(integerField(formData.get("from")) || "1");
  const to = Number(integerField(formData.get("to")) || "0");
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > 999) return { message: "اكتب من رقم إلى رقم، مثل من 1 إلى 20" };
  if (to - from >= MAX_TABLES) return { message: `الحد ${MAX_TABLES} طاولة لكل فرع` };
  return added(await addTables(getPool(), auth.active.establishmentId, branchId, Array.from({ length: to - from + 1 }, (_unused, i) => String(from + i))));
}

export async function addTableAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireManager();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const branchId = await branchOf(auth, formData);
  if (!branchId) return gone;
  const name = label.safeParse(formData.get("label"));
  if (!name.success) return { message: name.error.issues[0]?.message };
  return added(await addTables(getPool(), auth.active.establishmentId, branchId, [name.data]));
}

function added(result: Awaited<ReturnType<typeof addTables>>): ActionState {
  refresh();
  if (!result.ok) return { message: result.reason === "too_many" ? `الحد ${MAX_TABLES} طاولة لكل فرع` : "الفرع غير موجود" };
  if (result.added === 0) return { ok: true, message: "كل هذه الطاولات موجودة." };
  return { ok: true, message: result.skipped > 0 ? `أُضيفت ${result.added}، والباقي موجود من قبل.` : `أُضيفت ${result.added}.` };
}

export async function renameTableAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireManager();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const branchId = await branchOf(auth, formData);
  const id = z.uuid().safeParse(formData.get("tableId"));
  const name = label.safeParse(formData.get("label"));
  if (!branchId || !id.success) return gone;
  if (!name.success) return { message: name.error.issues[0]?.message };
  const result = await renameTable(getPool(), auth.active.establishmentId, branchId, id.data, name.data);
  refresh();
  if (result.ok) return { ok: true, message: "حُفظ" };
  return { message: result.reason === "duplicate" ? "يوجد طاولة بهذا الاسم" : "الطاولة غير موجودة" };
}

export async function removeTableAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireManager();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const branchId = await branchOf(auth, formData);
  const id = z.uuid().safeParse(formData.get("tableId"));
  if (!branchId || !id.success) return gone;
  const done = await removeTable(getPool(), auth.active.establishmentId, branchId, id.data);
  refresh();
  return done ? { ok: true } : { message: "الطاولة غير موجودة" };
}
