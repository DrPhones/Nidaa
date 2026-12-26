"use client";

import { ActionForm } from "@/components/action-form";
import { newScreenLinkAction, revokeScreenAction } from "./actions";
import { ScreenLinkBox, SCREEN_LINK_CHANGED } from "./screen-link-box";

/**
 * «إلغاء الرابط» and «رابط جديد» for one screen in the list. The forms use
 * display: contents, so both buttons share one row and a new link (or a
 * message) takes the full width below them.
 */
export function ScreenActions({ screenId, name }: { screenId: string; name: string }) {
  // The link shown when this screen was created no longer works: tell that box.
  const linkChanged = () => window.dispatchEvent(new CustomEvent(SCREEN_LINK_CHANGED, { detail: screenId }));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ActionForm
        action={revokeScreenAction}
        className="contents"
        confirm={`إلغاء رابط «${name}»؟ تتوقف الشاشة عن العمل.`}
        confirmLabel="نعم، ألغِ الرابط"
        onSuccess={linkChanged}
      >
        <input type="hidden" name="screenId" value={screenId} />
        <button className="btn-danger min-h-11">إلغاء الرابط</button>
      </ActionForm>
      <ActionForm
        action={newScreenLinkAction}
        className="contents"
        confirm={`الرابط الحالي لـ«${name}» سيتوقف. إنشاء رابط جديد؟`}
        confirmLabel="نعم، رابط جديد"
        onSuccess={linkChanged}
        result={(state) =>
          state.ok && state.link ? <ScreenLinkBox link={state.link} qrDataUrl={state.qrDataUrl} name={name} /> : null
        }
      >
        <input type="hidden" name="screenId" value={screenId} />
        <button className="btn-secondary min-h-11 px-3 py-2 text-sm">رابط جديد</button>
      </ActionForm>
    </div>
  );
}
