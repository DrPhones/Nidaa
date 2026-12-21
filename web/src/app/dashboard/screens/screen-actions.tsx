"use client";

import { ActionForm } from "@/components/action-form";
import { newScreenLinkAction, revokeScreenAction } from "./actions";
import { ScreenLinkBox } from "./screen-link-box";

/** «رابط جديد» and «إلغاء الرابط» for one screen in the list. */
export function ScreenActions({ screenId, name }: { screenId: string; name: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <ActionForm
          action={newScreenLinkAction}
          className="flex flex-col gap-2"
          confirm={`الرابط الحالي لـ«${name}» سيتوقف. إنشاء رابط جديد؟`}
          confirmLabel="نعم، رابط جديد"
          result={(state) =>
            state.ok && state.link ? <ScreenLinkBox link={state.link} qrDataUrl={state.qrDataUrl} name={name} /> : null
          }
        >
          <input type="hidden" name="screenId" value={screenId} />
          <button className="btn-secondary min-h-11 px-3 py-2 text-sm">رابط جديد</button>
        </ActionForm>
        <ActionForm
          action={revokeScreenAction}
          className="flex flex-col gap-2"
          confirm={`إلغاء رابط «${name}»؟ تتوقف الشاشة عن العمل.`}
          confirmLabel="نعم، ألغِ الرابط"
        >
          <input type="hidden" name="screenId" value={screenId} />
          <button className="btn-danger min-h-11">إلغاء الرابط</button>
        </ActionForm>
      </div>
    </div>
  );
}
