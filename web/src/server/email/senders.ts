import type { LoginCodeSender } from "../auth/login-codes";

const RESEND_ENDPOINT = "https://api.resend.com/emails";

function loginEmailHtml(code: string): string {
  // `code` is always six digits (generated server-side), so it needs no escaping.
  return `<!doctype html><html lang="ar" dir="rtl"><body style="font-family:Tahoma,Arial,sans-serif">
<p>رمز الدخول إلى لوحة التحكم:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p>
<p>الرمز صالح لمدة 10 دقائق ولمرة واحدة. إذا لم تطلبه فتجاهل هذه الرسالة.</p>
</body></html>`;
}

/** Sends sign-in codes through Resend's HTTP API. */
export class ResendSender implements LoginCodeSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(email: string, code: string, idempotencyKey: string): Promise<void> {
    const response = await this.fetchImpl(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        from: this.from,
        to: [email],
        subject: `رمز الدخول: ${code}`,
        text: `رمز الدخول إلى لوحة التحكم: ${code}\nصالح لمدة 10 دقائق ولمرة واحدة.`,
        html: loginEmailHtml(code),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      // The body may echo request details; keep only the status.
      throw new Error(`Email provider rejected the request (HTTP ${response.status})`);
    }
  }
}

/**
 * Development only: prints the code to the server console instead of sending
 * it. Refuses to run in production so it can never replace real delivery.
 */
export class ConsoleSender implements LoginCodeSender {
  async send(email: string, code: string): Promise<void> {
    if (process.env.NODE_ENV === "production") {
      throw new Error("EMAIL_TRANSPORT=console is not allowed in production");
    }
    console.info(`[dev email] sign-in code for ${email}: ${code}`);
  }
}

export function senderFromEnv(env: NodeJS.ProcessEnv = process.env): LoginCodeSender {
  if (env.EMAIL_TRANSPORT === "console") return new ConsoleSender();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    throw new Error("RESEND_API_KEY and EMAIL_FROM must be set (or EMAIL_TRANSPORT=console in development)");
  }
  return new ResendSender(env.RESEND_API_KEY, env.EMAIL_FROM);
}
