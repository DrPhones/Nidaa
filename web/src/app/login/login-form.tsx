"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "./actions";

const initial: LoginState = { step: "email", email: "" };

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, initial);

  return (
    <form action={action} className="flex flex-col gap-4">
      {state.step === "email" ? (
        <>
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">البريد الإلكتروني</span>
            <input
              name="email"
              type="email"
              dir="ltr"
              required
              autoComplete="email"
              defaultValue={state.email}
              className="input"
              placeholder="you@example.com"
            />
          </label>
          <button name="intent" value="request" disabled={pending} className="btn-primary">
            {pending ? "جارٍ الإرسال…" : "أرسل رمز الدخول"}
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-zinc-600">
            أرسلنا رمزاً من 6 أرقام إلى <span dir="ltr" className="font-medium">{state.email}</span>
          </p>
          <input type="hidden" name="email" value={state.email} />
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">رمز الدخول</span>
            <input
              name="code"
              inputMode="numeric"
              maxLength={6}
              required
              autoComplete="one-time-code"
              dir="ltr"
              className="input text-center text-2xl tracking-[0.5em]"
            />
          </label>
          <button name="intent" value="verify" disabled={pending} className="btn-primary">
            {pending ? "جارٍ التحقق…" : "دخول"}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              name="intent"
              value="resend"
              formNoValidate
              disabled={pending}
              className="btn-link inline-flex min-h-11 items-center"
            >
              أرسل رمزاً جديداً
            </button>
            <button
              name="intent"
              value="restart"
              formNoValidate
              disabled={pending}
              className="btn-link inline-flex min-h-11 items-center"
            >
              استخدم بريداً آخر
            </button>
          </div>
        </>
      )}
      {state.notice && (
        <p role="status" className="rounded-lg bg-zinc-100 p-3 text-sm text-zinc-800">
          {state.notice}
        </p>
      )}
      {state.message && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {state.message}
        </p>
      )}
    </form>
  );
}
