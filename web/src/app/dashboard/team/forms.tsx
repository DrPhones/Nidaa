"use client";

import { useActionState } from "react";
import type { ActionState } from "@/components/action-form";
import { addStaffAction, saveBranchAction } from "./actions";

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

function Message({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return (
    <p role="status" className={`w-full text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`}>
      {state.message}
    </p>
  );
}

export function AddStaffForm({ branches }: { branches: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(addStaffAction, {} as ActionState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2 rounded-xl border border-zinc-200 bg-white p-4">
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
      <button disabled={pending} className="btn-primary">
        إضافة
      </button>
      <Message state={state} />
    </form>
  );
}

export function BranchForm({
  branch,
}: {
  branch?: { id: string; name: string; timezone: string; dayStartsAt: string };
}) {
  const [state, action, pending] = useActionState(saveBranchAction, {} as ActionState);
  const known = TIMEZONES.some(([tz]) => tz === branch?.timezone);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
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
      <button disabled={pending} className={branch ? "btn-secondary" : "btn-primary"}>
        {branch ? "حفظ" : "إضافة فرع"}
      </button>
      <Message state={state} />
    </form>
  );
}
