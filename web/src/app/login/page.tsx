import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "تسجيل الدخول | نداء" };

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">تسجيل الدخول</h1>
        <p className="text-sm text-zinc-600">نرسل لك رمزاً على بريدك. لا كلمة مرور.</p>
      </div>
      <LoginForm />
    </main>
  );
}
