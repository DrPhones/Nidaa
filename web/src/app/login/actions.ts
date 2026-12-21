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
  /** A neutral note (not an error), such as "a new code was sent". */
  notice?: string;
};

const MESSAGES = {
  invalid_email: "اكتب بريداً إلكترونياً صحيحاً.",
  rate_limited: "طلبت رموزاً كثيرة. انتظر ربع ساعة ثم حاول مرة أخرى.",
  daily_limit: "وصلت للحد اليومي لطلب الرموز لهذا البريد. حاول غداً.",
  send_failed: "تعذّر إرسال الرمز الآن. حاول بعد قليل.",
  invalid_code: "الرمز غير صحيح أو انتهت صلاحيته.",
  too_many_attempts: "محاولات خاطئة كثيرة. اطلب رمزاً جديداً.",
  unavailable: "تعذّر الدخول الآن. حاول بعد قليل.",
} as const;

export async function loginAction(previous: LoginState, formData: FormData): Promise<LoginState> {
  const intent = formData.get("intent");
  const email = String(formData.get("email") ?? "");

  if (intent === "request" || intent === "resend") {
    let result;
    try {
      const secret = loadAuthSecret(process.env.AUTH_SECRET);
      result = await requestLoginCode(getPool(), { email, ip: await clientIp() }, { secret, sender: senderFromEnv() });
    } catch (error) {
      console.error("login code delivery failed:", error instanceof Error ? error.message : error);
      return { step: intent === "resend" ? "code" : "email", email, message: MESSAGES.send_failed };
    }
    if (!result.ok) {
      // A refused resend keeps the code step: the code already sent may still be valid.
      const keepCodeStep = intent === "resend" && result.reason !== "invalid_email";
      return { step: keepCodeStep ? "code" : "email", email, message: MESSAGES[result.reason] };
    }
    return {
      step: "code",
      email: result.email,
      notice: intent === "resend" ? "أرسلنا رمزاً جديداً. الرمز السابق لم يعد صالحاً." : undefined,
    };
  }

  if (intent === "verify") {
    let secret: Buffer;
    try {
      secret = loadAuthSecret(process.env.AUTH_SECRET);
    } catch (error) {
      console.error("sign-in unavailable:", error instanceof Error ? error.message : error);
      return { step: "code", email, message: MESSAGES.unavailable };
    }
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
  // An unknown intent should not look like nothing happened.
  return { ...previous, message: MESSAGES.unavailable };
}
