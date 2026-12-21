"use client";

import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { addStaffAction, saveBranchAction, type AddStaffState } from "./actions";

const TIMEZONES = [
  ["Asia/Riyadh", "السعودية"],
  ["Asia/Dubai", "الإمارات"],
  ["Asia/Qatar", "قطر"],
  ["Asia/Bahrain", "البحرين"],
  ["Asia/Kuwait", "الكويت"],
  ["Asia/Muscat", "عُمان"],
  ["Africa/Cairo", "مصر"],
  ["Asia/Amman", "الأردن"],
] as const;

/** After adding someone: where they sign in, ready to send them. */
function LoginNote({ state }: { state: AddStaffState }) {
  if (!state.ok || !state.loginUrl || !state.email) return null;
  const note = `ادخل على ${state.loginUrl} ببريدك ${state.email}، ويصلك رمز الدخول عليه.`;
  return (
    <div className="flex w-full flex-col gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-zinc-800">
      <p>
        أرسل له: يفتح{" "}
        <a href={state.loginUrl} target="_blank" dir="ltr" className="text-brand underline underline-offset-4">
          {state.loginUrl}
        </a>{" "}
        ويكتب بريده <span dir="ltr">{state.email}</span>، فيصله رمز الدخول على هذا البريد.
      </p>
      <CopyButton text={note} label="نسخ الرسالة" />
    </div>
  );
}

export function AddStaffForm({ branches }: { branches: { id: string; name: string }[] }) {
  return (
    <ActionForm
      action={addStaffAction}
      className="flex flex-wrap items-end gap-2 rounded-xl border border-zinc-200 bg-white p-4"
      result={(state) => <LoginNote state={state} />}
    >
      <label className="flex min-w-56 flex-1 flex-col gap-1">
        <span className="text-sm font-medium">البريد الإلكتروني</span>
        <input name="email" type="email" required dir="ltr" className="input" autoComplete="off" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">الدور</span>
        <select name="role" className="input" defaultValue="cashier">
          <option value="cashier">كاشير</option>
          <option value="branch_manager">مدير فرع</option>
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">الفرع</span>
        <select name="branchId" className="input">
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <button className="btn-primary">إضافة</button>
    </ActionForm>
  );
}

export function BranchForm({
  branch,
}: {
  branch?: { id: string; name: string; timezone: string; dayStartsAt: string };
}) {
  const known = TIMEZONES.some(([tz]) => tz === branch?.timezone);
  return (
    <ActionForm action={saveBranchAction} className="flex flex-wrap items-end gap-2">
      {branch && <input type="hidden" name="branchId" value={branch.id} />}
      <label className="flex min-w-44 flex-1 flex-col gap-1">
        <span className="text-sm font-medium">اسم الفرع</span>
        <input name="name" required maxLength={120} defaultValue={branch?.name ?? ""} className="input" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">المنطقة الزمنية</span>
        <select name="timezone" className="input" defaultValue={branch?.timezone ?? "Asia/Riyadh"}>
          {!known && branch && <option value={branch.timezone}>{branch.timezone}</option>}
          {TIMEZONES.map(([tz, label]) => (
            <option key={tz} value={tz}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">يبدأ يوم العمل</span>
        <input name="dayStartsAt" type="time" required defaultValue={branch?.dayStartsAt ?? "04:00"} className="input w-32" dir="ltr" />
      </label>
      <button className={branch ? "btn-secondary" : "btn-primary"}>{branch ? "حفظ" : "إضافة فرع"}</button>
    </ActionForm>
  );
}
