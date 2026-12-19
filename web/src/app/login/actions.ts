"use server";

import { redirect } from "next/navigation";
import { requestLoginCode, verifyLoginCode, loadAuthSecret } from "@/server/auth/login-codes";
import { createSession } from "@/server/auth/sessions";
import { getPool } from "@/server/db/pool";
import { senderFromEnv } from "@/server/email/senders";
import { clientIp, writeSessionCookie } from "@/server/session-cookie";

export type LoginState = {
  step: "email" | "code";
  email: string;
  message?: string;
};

const MESSAGES = {
  invalid_email: "اكتب بريداً إلكترونياً صحيحاً.",
  rate_limited: "طلبت رموزاً كثيرة. انتظر ربع ساعة ثم حاول مرة أخرى.",
  send_failed: "تعذّر إرسال الرمز الآن. حاول بعد قليل.",
  invalid_code: "الرمز غير صحيح أو انتهت صلاحيته.",
  too_many_attempts: "محاولات خاطئة كثيرة. اطلب رمزاً جديداً.",
} as const;

export async function loginAction(previous: LoginState, formData: FormData): Promise<LoginState> {
  const intent = formData.get("intent");
  const email = String(formData.get("email") ?? "");
  const secret = loadAuthSecret(process.env.AUTH_SECRET);

  if (intent === "request") {
    let result;
    try {
      result = await requestLoginCode(getPool(), { email, ip: await clientIp() }, { secret, sender: senderFromEnv() });
    } catch (error) {
      console.error("login code delivery failed:", error instanceof Error ? error.message : error);
      return { step: "email", email, message: MESSAGES.send_failed };
    }
    if (!result.ok) return { step: "email", email, message: MESSAGES[result.reason] };
    return { step: "code", email: result.email };
  }

  if (intent === "verify") {
    const result = await verifyLoginCode(getPool(), { email, code: String(formData.get("code") ?? "") }, { secret });
    if (!result.ok) {
      return {
        step: result.reason === "too_many_attempts" ? "email" : "code",
        email,
        message: MESSAGES[result.reason],
      };
    }
    const session = await createSession(getPool(), result.userId);
    await writeSessionCookie(session.token, session.expiresAt);
    redirect("/dashboard");
  }

  if (intent === "restart") return { step: "email", email: "" };
  return previous;
}
