import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "الدخول أو تسجيل محل جديد" };

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">الدخول أو تسجيل محل جديد</h1>
        <p className="text-sm text-zinc-600">نرسل لك رمزاً على بريدك، بلا كلمة مرور. إن لم يكن لديك حساب، ننشئه لك.</p>
      </div>
      <LoginForm />
    </main>
  );
}
