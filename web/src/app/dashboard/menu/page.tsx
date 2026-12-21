import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { ITEMS, arabicCount } from "@/lib/arabic-count";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { ALLERGEN_LABELS, ALLERGENS, getMenu, type MenuItem, type MenuSection } from "@/server/menu";
import {
  addOptionAction,
  createItemAction,
  deleteOptionAction,
  createSectionAction,
  deleteItemAction,
  deleteSectionAction,
  publishAllAction,
  togglePublishedAction,
  toggleSoldOutAction,
  updateItemAction,
  updateSectionAction,
} from "./actions";
import { ImportForm } from "./import-form";
import { ItemPhoto } from "./item-photo";

export const metadata: Metadata = { title: "المنيو" };

function ItemFields({ sections, item, sectionId }: { sections: MenuSection[]; item?: MenuItem; sectionId: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 sm:col-span-2">
        <span className="text-sm font-medium">القسم</span>
        <select name="sectionId" defaultValue={item?.sectionId ?? sectionId} className="input">
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nameAr}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">الاسم بالعربي</span>
        <input name="nameAr" required maxLength={120} defaultValue={item?.nameAr} className="input" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">الاسم بالإنجليزي (اختياري)</span>
        <input name="nameEn" dir="ltr" maxLength={120} defaultValue={item?.nameEn ?? ""} className="input" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">الوصف بالعربي</span>
        <textarea name="descriptionAr" maxLength={500} rows={2} defaultValue={item?.descriptionAr ?? ""} className="input" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">الوصف بالإنجليزي</span>
        <textarea
          name="descriptionEn"
          dir="ltr"
          maxLength={500}
          rows={2}
          defaultValue={item?.descriptionEn ?? ""}
          className="input"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">السعر (ريال)</span>
        <input
          name="price"
          required
          inputMode="decimal"
          dir="ltr"
          defaultValue={item?.price}
          className="input"
          placeholder="25.50"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">السعرات الحرارية (اختياري)</span>
        <input
          name="calories"
          inputMode="numeric"
          dir="ltr"
          defaultValue={item?.calories ?? ""}
          className="input"
        />
      </label>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2 sm:col-span-2">
        <legend className="mb-1 text-sm font-medium">مسببات الحساسية</legend>
        {ALLERGENS.map((a) => (
          <label key={a} className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" name="allergens" value={a} defaultChecked={item?.allergens.includes(a)} />
            {ALLERGEN_LABELS[a]}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

function ItemRow({ item, sections }: { item: MenuItem; sections: MenuSection[] }) {
  return (
    <li className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col">
          <span className="font-medium">{item.nameAr}</span>
          <span className="text-sm text-zinc-600">{item.price} ر.س</span>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs">
          <span
            className={`rounded-full px-2 py-0.5 ${item.status === "published" ? "bg-emerald-100 text-emerald-800" : "bg-zinc-100 text-zinc-700"}`}
          >
            {item.status === "published" ? "منشور" : "مسودة"}
          </span>
          {item.soldOut && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">نفد اليوم</span>}
          {item.priceNeedsReview && (
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">السعر يحتاج مراجعة</span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <ActionForm action={togglePublishedAction} className="flex flex-col gap-1">
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="publish" value={item.status === "published" ? "0" : "1"} />
          <button className="btn-secondary min-h-11 px-3 py-2 text-sm">{item.status === "published" ? "إخفاء" : "نشر"}</button>
        </ActionForm>
        <ActionForm action={toggleSoldOutAction} className="flex flex-col gap-1">
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="soldOut" value={item.soldOut ? "0" : "1"} />
          <button className="btn-secondary min-h-11 px-3 py-2 text-sm">{item.soldOut ? "متوفر" : "نفد اليوم"}</button>
        </ActionForm>
        <ActionForm
          action={deleteItemAction}
          className="flex flex-col gap-1"
          confirm={`حذف «${item.nameAr}» من المنيو؟`}
        >
          <input type="hidden" name="itemId" value={item.id} />
          <button className="btn-danger min-h-11">حذف</button>
        </ActionForm>
      </div>
      {item.options.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-sm">
          {item.options.map((o) => (
            <li key={o.id} className="flex items-center gap-1 rounded-full border border-zinc-200 py-0.5 pe-1 ps-3">
              <span>
                {o.kind === "size" ? "حجم" : "إضافة"}: {o.nameAr} ·{" "}
                <span dir="ltr">
                  {o.kind === "addon" ? "+" : ""}
                  {o.price}
                </span>{" "}
                ر.س
              </span>
              <ActionForm action={deleteOptionAction} className="flex items-center gap-1" confirm={`حذف «${o.nameAr}»؟`}>
                <input type="hidden" name="optionId" value={o.id} />
                <button
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-lg text-red-700 hover:bg-red-50"
                  aria-label={`حذف ${o.nameAr}`}
                >
                  ×
                </button>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary className="btn-link cursor-pointer py-3">أحجام وإضافات</summary>
        <ActionForm action={addOptionAction} className="mt-2 flex flex-wrap items-end gap-2">
          <input type="hidden" name="itemId" value={item.id} />
          <select name="kind" className="input w-28" aria-label="النوع">
            <option value="size">حجم</option>
            <option value="addon">إضافة</option>
          </select>
          <input name="nameAr" required maxLength={60} placeholder="مثل: كبير" className="input w-36" aria-label="الاسم بالعربي" />
          <input name="nameEn" dir="ltr" maxLength={60} placeholder="Large (optional)" className="input w-36" aria-label="الاسم بالإنجليزي" />
          <input
            name="price"
            required
            inputMode="decimal"
            dir="ltr"
            placeholder="0.00"
            className="input w-24"
            aria-label="السعر: للحجم سعره كاملاً، وللإضافة المبلغ الزائد"
          />
          <button className="btn-secondary">إضافة</button>
        </ActionForm>
        <p className="mt-1 text-xs text-zinc-500">الحجم: سعره كاملاً. الإضافة: المبلغ الزائد على سعر الصنف.</p>
      </details>
      <details>
        <summary className="btn-link cursor-pointer py-3">{item.photoVersion !== null ? "الصورة" : "إضافة صورة"}</summary>
        <div className="mt-2">
          <ItemPhoto itemId={item.id} name={item.nameAr} version={item.photoVersion} />
        </div>
      </details>
      <details>
        <summary className="btn-link cursor-pointer py-3">تعديل</summary>
        <ActionForm action={updateItemAction} className="mt-3 flex flex-col gap-3">
          <input type="hidden" name="itemId" value={item.id} />
          <ItemFields sections={sections} item={item} sectionId={item.sectionId} />
          <button className="btn-primary self-start">حفظ</button>
        </ActionForm>
      </details>
    </li>
  );
}

/** Unpublished items are easy to miss: say how many there are and publish them in one press. */
function DraftsBanner({ sections }: { sections: MenuSection[] }) {
  const drafts = sections.flatMap((s) => s.items).filter((i) => i.status === "draft");
  if (drafts.length === 0) return null;
  const needReview = drafts.filter((i) => i.priceNeedsReview).length;
  const ready = drafts.length - needReview;
  return (
    <section aria-labelledby="drafts-title" className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <h2 id="drafts-title" className="font-semibold text-zinc-900">
        في المسودات: {arabicCount(drafts.length, ITEMS)}
      </h2>
      <p className="text-sm text-zinc-700">
        العملاء لا يرون المسودات حتى تنشرها.
        {needReview > 0 && ` منها ${arabicCount(needReview, ITEMS)} من الاستيراد بسعر ينتظر اعتمادك.`}
      </p>
      {needReview > 0 && (
        <Link href="/dashboard/menu/review" className="btn-primary min-h-11 self-start">
          راجع الأسعار واعتمدها ({needReview})
        </Link>
      )}
      {ready > 0 && (
        <ActionForm action={publishAllAction} className="flex flex-col gap-2">
          <button className={`${needReview > 0 ? "btn-secondary" : "btn-primary"} min-h-11 self-start`}>
            {needReview > 0 ? `نشر الجاهز (${ready})` : "نشر الكل"}
          </button>
        </ActionForm>
      )}
    </section>
  );
}

async function MenuEditor() {
  const auth = await requireOwner();
  const sections = await getMenu(getPool(), auth.active.establishmentId);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">المنيو</h1>
          <p className="text-sm text-zinc-600">{auth.active.establishmentName}</p>
        </div>
        <div className="flex flex-wrap gap-4">
          <Link href="/dashboard/menu/qr" className="btn-link inline-flex min-h-11 items-center">
            باركود للطباعة
          </Link>
          <Link href={`/m/${auth.active.establishmentSlug}`} className="btn-link inline-flex min-h-11 items-center" target="_blank">
            معاينة المنيو
          </Link>
        </div>
      </header>

      <DraftsBanner sections={sections} />

      <details className="rounded-xl border border-zinc-200 bg-white p-4" open={sections.length === 0}>
        <summary className="cursor-pointer py-2.5 font-semibold">أنشئ المنيو تلقائياً: من صور أو من رابط</summary>
        <div className="mt-3">
          <ImportForm />
        </div>
      </details>

      {sections.map((section) => (
        <section key={section.id} className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{section.nameAr}</h2>
            <ActionForm
              action={deleteSectionAction}
              className="flex flex-col gap-1"
              confirm={`حذف قسم «${section.nameAr}»؟`}
            >
              <input type="hidden" name="sectionId" value={section.id} />
              <button className="btn-danger min-h-11">حذف القسم</button>
            </ActionForm>
          </div>
          <details>
            <summary className="btn-link cursor-pointer py-3">تعديل اسم القسم</summary>
            <ActionForm action={updateSectionAction} className="mt-2 flex flex-wrap items-end gap-2">
              <input type="hidden" name="sectionId" value={section.id} />
              <input name="nameAr" required maxLength={80} defaultValue={section.nameAr} className="input max-w-xs" />
              <input name="nameEn" dir="ltr" maxLength={80} defaultValue={section.nameEn ?? ""} className="input max-w-xs" />
              <button className="btn-secondary">حفظ</button>
            </ActionForm>
          </details>
          {section.items.length > 0 ? (
            <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200">
              {section.items.map((item) => (
                <ItemRow key={item.id} item={item} sections={sections} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">لا أصناف بعد.</p>
          )}
          <details>
            <summary className="btn-link cursor-pointer py-3">+ إضافة صنف</summary>
            <ActionForm action={createItemAction} className="mt-3 flex flex-col gap-3">
              <ItemFields sections={sections} sectionId={section.id} />
              <button className="btn-primary self-start">إضافة</button>
            </ActionForm>
          </details>
        </section>
      ))}

      <section className="flex flex-col gap-2 rounded-xl border border-dashed border-zinc-300 p-4">
        <h2 className="font-semibold">قسم جديد</h2>
        <ActionForm action={createSectionAction} className="flex flex-wrap items-end gap-2">
          <input name="nameAr" required maxLength={80} placeholder="مثل: الأطباق الرئيسية" className="input max-w-xs" />
          <input name="nameEn" dir="ltr" maxLength={80} placeholder="Mains (optional)" className="input max-w-xs" />
          <button className="btn-primary">إضافة القسم</button>
        </ActionForm>
      </section>
    </div>
  );
}

export default function MenuPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard" className="btn-link inline-flex min-h-11 items-center self-start">
        → لوحة التحكم
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <MenuEditor />
      </Suspense>
    </main>
  );
}
