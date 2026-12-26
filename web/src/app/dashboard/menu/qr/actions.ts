"use server";

import { requireManager } from "@/server/dal";
import { rememberQrPrinted } from "../../qr-printed";

/** Called when somebody presses «طباعة»: ticks the step on the dashboard checklist. */
export async function markQrPrintedAction(): Promise<void> {
  const auth = await requireManager();
  await rememberQrPrinted(auth.active.establishmentId);
}
