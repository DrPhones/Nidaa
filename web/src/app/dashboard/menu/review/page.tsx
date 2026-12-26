import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { ITEMS, arabicCount } from "@/lib/arabic-count";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { getMenu } from "@/server/menu";
import { confirmPricesAction } from "../actions";

export const metadata: Metadata = { title: "مراجعة الأسعار" };

/**
 * Every imported item whose price the owner has not confirmed yet, on one
 * screen: they read each price, fix what was misread, and confirm them all with
 * one press. Nothing imported goes live before this.
 */
async function Review() {
  const auth = await requireOwner();
  const sections = (await getMenu(getPool(), auth.active.establishmentId))
    .map((s) => ({ ...s, items: s.items.filter((i) => i.priceNeedsReview) }))
    .filter((s) => s.items.length > 0);
  const count = sections.reduce((n, s) => n + s.items.length, 0);

  if (count === 0) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold">مراجعة الأسعار</h1>
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">لا أسعار تنتظر المراجعة.</p>
        <Link href="/dashboard/menu" className="btn-primary self-start">
          العودة للمنيو
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">مراجعة الأسعار</h1>
        <p className="text-sm text-zinc-700">
          {arabicCount(count, ITEMS)} من الاستيراد. تأكد من كل سعر وصحّح ما قُرئ خطأ، ثم اعتمدها كلها بضغطة واحدة. الحقل
          الفارغ يبقى صنفه في المسودات.
        </p>
      </header>
      {/* Enter in a price field does nothing: only a pressed button confirms, and the first button never publishes. */}
      <ActionForm action={confirmPricesAction} className="flex flex-col gap-5" enterSubmits={false}>
        {sections.map((section) => (
          <section key={section.id} className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4">
            <h2 className="flex flex-wrap items-baseline gap-x-2 font-semibold">
              {section.nameAr}
              {section.nameEn && (
                <span dir="ltr" className="text-sm font-normal text-zinc-600">
                  {section.nameEn}
                </span>
              )}
            </h2>
            <ul className="divide-y divide-zinc-200">
              {section.items.map((item) => {
                const unread = Number(item.price) === 0;
                return (
                  <li key={item.id} className="flex items-center gap-3 py-3">
                    {item.photoVersion !== null && (
                      // eslint-disable-next-line @next/next/no-img-element -- the shop's own small photo, served by our route
                      <img
                        src={`/dashboard/menu/photo/${item.id}?v=${item.photoVersion}`}
                        alt=""
                        width={56}
                        height={56}
                        loading="lazy"
                        className="h-14 w-14 shrink-0 rounded-lg object-cover"
                      />
                    )}
                    <label htmlFor={`price-${item.id}`} className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium">{item.nameAr}</span>
                      {/* Shown because customers will see it: nothing imported goes live unseen. */}
                      {item.nameEn && (
                        <span dir="ltr" className="text-sm text-zinc-600 rtl:text-right">
                          {item.nameEn}
                        </span>
                      )}
                      {item.descriptionAr && <span className="text-sm text-zinc-600">{item.descriptionAr}</span>}
                      {unread && <span className="text-sm font-medium text-amber-700">لم يُقرأ السعر: اكتبه</span>}
                    </label>
                    <div className="flex shrink-0 items-center gap-2">
                      <input
                        id={`price-${item.id}`}
                        name={`price:${item.id}`}
                        inputMode="decimal"
                        dir="ltr"
                        defaultValue={unread ? "" : item.price}
                        placeholder="0.00"
                        className={`input w-24 text-center ${unread ? "border-amber-500" : ""}`}
                      />
                      <span className="text-sm text-zinc-600">ر.س</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <div className="sticky bottom-0 -mx-6 flex flex-wrap gap-3 border-t border-zinc-200 bg-white/95 px-6 py-3 backdrop-blur">
          {/* The first button is the one a browser uses for an implicit submit, so it is the one that does not publish. */}
          <button name="publish" value="0" className="btn-secondary">
            اعتمد بلا نشر
          </button>
          <button name="publish" value="1" className="btn-primary">
            اعتمد الأسعار وانشر
          </button>
        </div>
      </ActionForm>
    </div>
  );
}

export default function ReviewPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard/menu" className="btn-link inline-flex min-h-11 items-center self-start">
        → المنيو
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-600">جارٍ التحميل…</p>}>
        <Review />
      </Suspense>
    </main>
  );
}
