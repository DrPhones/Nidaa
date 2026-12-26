"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { deleteSession, setActiveEstablishment } from "@/server/auth/sessions";
import { getPool } from "@/server/db/pool";
import { clearSessionCookie, readSessionToken } from "@/server/session-cookie";

export async function logoutAction(): Promise<void> {
  const token = await readSessionToken();
  if (token) await deleteSession(getPool(), token);
  await clearSessionCookie();
  redirect("/login");
}

export async function switchEstablishmentAction(formData: FormData): Promise<void> {
  const token = await readSessionToken();
  if (!token) redirect("/login");
  const establishmentId = z.uuid().safeParse(formData.get("establishmentId"));
  // setActiveEstablishment refuses establishments the user is not a member of.
  if (establishmentId.success) await setActiveEstablishment(getPool(), token, establishmentId.data);
  redirect("/dashboard");
}
