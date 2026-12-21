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
        <input
          name="name"
          required
          maxLength={120}
          defaultValue={state.values?.name}
          className="input"
          placeholder="مقهى الورد"
        />
        <FieldError errors={state.fieldErrors?.name} />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">رابط المنيو</span>
        <span className="text-sm text-zinc-600">حروف إنجليزية صغيرة وأرقام وشرطة بلا مسافات، مثل ward-cafe</span>
        <input
          name="slug"
          required
          dir="ltr"
          maxLength={40}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          defaultValue={state.values?.slug}
          className="input"
          placeholder="ward-cafe"
        />
        <FieldError errors={state.fieldErrors?.slug} />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">اسم الفرع الأول</span>
        <input
          name="branchName"
          required
          maxLength={120}
          defaultValue={state.values?.branchName}
          className="input"
          placeholder="فرع النهضة"
        />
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
