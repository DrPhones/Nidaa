"use client";

import { useState, useTransition } from "react";
import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import {
  addStaffAction,
  lookupBranchLocationAction,
  saveBranchAction,
  saveBranchLocationAction,
  updateStaffAction,
  type AddStaffState,
  type LookupLocationState,
} from "./actions";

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

/** `managers`: whether this person may also add branch managers (owners only). */
export function AddStaffForm({ branches, managers }: { branches: { id: string; name: string }[]; managers: boolean }) {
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
          {managers && <option value="branch_manager">مدير فرع</option>}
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

export function StaffRoleForm({ userId, role, branchId, branches }: { userId: string; role: "branch_manager" | "cashier"; branchId: string | null; branches: { id: string; name: string }[] }) {
  return (
    <ActionForm action={updateStaffAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="userId" value={userId} />
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">الدور</span>
        <select name="role" className="input" defaultValue={role}>
          <option value="cashier">كاشير</option>
          <option value="branch_manager">مدير فرع</option>
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">الفرع</span>
        <select name="branchId" className="input" defaultValue={branchId ?? undefined}>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <button className="btn-secondary min-h-11">حفظ</button>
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
        <input name="dayStartsAt" type="time" required defaultValue={branch?.dayStartsAt ?? "04:00"} className="input w-40" dir="ltr" />
      </label>
      <button className={branch ? "btn-secondary" : "btn-primary"}>{branch ? "حفظ" : "إضافة فرع"}</button>
    </ActionForm>
  );
}

export type BranchLocationValues = {
  id: string;
  mapsUrl: string | null;
  latitude: string | null;
  longitude: string | null;
  street: string | null;
  district: string | null;
  city: string | null;
};

/**
 * The branch's Google Maps link and address. «اجلب العنوان من الرابط» asks the
 * server to read the address from the link and fills the fields, which stay
 * editable because map data can be wrong; nothing is saved until «حفظ».
 */
export function BranchLocationForm({ branch }: { branch: BranchLocationValues }) {
  const [mapsUrl, setMapsUrl] = useState(branch.mapsUrl ?? "");
  const [street, setStreet] = useState(branch.street ?? "");
  const [district, setDistrict] = useState(branch.district ?? "");
  const [city, setCity] = useState(branch.city ?? "");
  // The coordinates belong to one link: a changed link is saved without them.
  const [point, setPoint] = useState({ url: branch.mapsUrl ?? "", latitude: branch.latitude ?? "", longitude: branch.longitude ?? "" });
  const [found, setFound] = useState<LookupLocationState | null>(null);
  const [looking, startLookup] = useTransition();
  const link = mapsUrl.trim();
  const samePoint = point.url === link;

  function lookup() {
    setFound(null);
    startLookup(async () => {
      let result: LookupLocationState;
      try {
        result = await lookupBranchLocationAction(link);
      } catch {
        result = { ok: false, message: "تعذّر جلب العنوان الآن. حاول مرة أخرى، أو اكتب العنوان بنفسك." };
      }
      const s = result.suggestion;
      if (s) {
        setPoint({ url: link, latitude: s.latitude ?? "", longitude: s.longitude ?? "" });
        // A found address replaces all three parts together; when none was found, what was typed stays.
        if (s.street || s.district || s.city) {
          setStreet(s.street ?? "");
          setDistrict(s.district ?? "");
          setCity(s.city ?? "");
        }
      }
      setFound(result);
    });
  }

  return (
    <ActionForm action={saveBranchLocationAction} className="flex flex-col gap-3" onSuccess={() => setFound(null)}>
      <input type="hidden" name="branchId" value={branch.id} />
      <input type="hidden" name="latitude" value={samePoint ? point.latitude : ""} />
      <input type="hidden" name="longitude" value={samePoint ? point.longitude : ""} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-56 flex-1 flex-col gap-1">
          <span className="text-sm font-medium">رابط الفرع في خرائط قوقل</span>
          <input
            name="mapsUrl"
            type="url"
            inputMode="url"
            dir="ltr"
            maxLength={2048}
            autoComplete="off"
            placeholder="https://maps.app.goo.gl/..."
            value={mapsUrl}
            onChange={(e) => {
              setMapsUrl(e.target.value);
              // What was read belongs to the previous link.
              setFound(null);
            }}
            className="input"
          />
        </label>
        <button type="button" className="btn-secondary min-h-11" disabled={looking || !link} onClick={lookup}>
          {looking ? "جارٍ جلب العنوان…" : "اجلب العنوان من الرابط"}
        </button>
      </div>
      <p className="text-sm text-zinc-600">
        في خرائط قوقل افتح صفحة الفرع واضغط «مشاركة» ثم «نسخ الرابط»، والصقه هنا.
      </p>
      <div role="status" className="flex flex-col gap-1 empty:hidden">
        {found?.suggestion?.placeName && (
          <p className="text-sm text-zinc-700">
            المكان في الخرائط: <bdi className="font-medium">{found.suggestion.placeName}</bdi>
          </p>
        )}
        {found && <p className={`text-sm ${found.ok ? "text-emerald-700" : "text-red-700"}`}>{found.message}</p>}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">الشارع</span>
          <input name="street" maxLength={120} value={street} onChange={(e) => setStreet(e.target.value)} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">الحي</span>
          <input name="district" maxLength={120} value={district} onChange={(e) => setDistrict(e.target.value)} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">المدينة</span>
          <input name="city" maxLength={120} value={city} onChange={(e) => setCity(e.target.value)} className="input" />
        </label>
      </div>
      <button className="btn-secondary min-h-11 self-start">حفظ الموقع</button>
    </ActionForm>
  );
}
