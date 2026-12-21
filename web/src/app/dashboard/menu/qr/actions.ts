"use server";

import { requireOwner } from "@/server/dal";
import { rememberQrPrinted } from "../../qr-printed";

/** Called when the owner presses «طباعة»: ticks the step on the dashboard checklist. */
export async function markQrPrintedAction(): Promise<void> {
  const auth = await requireOwner();
  await rememberQrPrinted(auth.active.establishmentId);
}
