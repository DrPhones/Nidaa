"use client";

import { useActionState } from "react";
import { createEstablishmentAction, type OnboardingState } from "./actions";

function FieldError({ errors }: { errors?: string[] }) {
  if (!errors?.length) return null;
  return <span className="text-sm text-red-700">{errors[0]}</span>;
}

export function OnboardingForm() {
  const [state, action, pending] = useActionState(createEstablishmentAction, {} as OnboardingState);

  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">اسم المنشأة</span>
        <input name="name" required maxLength={120} className="input" placeholder="مطعم نور محل" />
        <FieldError errors={state.fieldErrors?.name} />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">رابط المنيو</span>
        <span className="text-xs text-zinc-500">حروف إنجليزية صغيرة وأرقام وشرطة، مثل nour-mahal</span>
        <input
          name="slug"
          required
          dir="ltr"
          pattern="[a-z0-9][a-z0-9\-]{2,39}"
          maxLength={40}
          className="input"
          placeholder="nour-mahal"
        />
        <FieldError errors={state.fieldErrors?.slug} />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">اسم الفرع الأول</span>
        <input name="branchName" required maxLength={120} className="input" placeholder="فرع النهضة" />
        <FieldError errors={state.fieldErrors?.branchName} />
      </label>
      <button disabled={pending} className="btn-primary">
        {pending ? "جارٍ الإنشاء…" : "إنشاء المنشأة"}
      </button>
      {state.message && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {state.message}
        </p>
      )}
    </form>
  );
}
