import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { DashPage } from "@/components/dash-page";
import { ITEMS, arabicCount } from "@/lib/arabic-count";
import { foldForSearch } from "@/lib/arabic-search";
import { BUSINESS } from "@/lib/business-kind";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { getMenu, type MenuSection } from "@/server/menu";
import {
  addStarterSectionsAction,
  createSectionAction,
  deleteSectionAction,
  pasteItemsAction,
  publishAllAction,
  updateSectionAction,
} from "./actions";
import { ImportForm } from "./import-form";
import { ItemRow } from "./item-row";
import { MenuFilter, Shown } from "./menu-filter";
import { MoveButtons } from "./move-buttons";

export const metadata: Metadata = { title: "المنيو" };

/** Unpublished items are easy to miss: say how many there are and publish them in one press. */
function DraftsBanner({ sections }: { sections: MenuSection[] }) {
  const drafts = sections.flatMap((s) => s.items).filter((i) => i.status === "draft");
  if (drafts.length === 0) return null;
  const needReview = drafts.filter((i) => i.priceNeedsReview).length;
  const ready = drafts.length - needReview;
  return (
    <section aria-labelledby="drafts-title" className="flex flex-col gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-4">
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

/** The three quick ways to fill a menu, before typing items one by one. */
function QuickStart({ empty, sections }: { empty: boolean; sections: string[] }) {
  const summary = "flex min-h-12 cursor-pointer items-center font-semibold";
  return (
    <section aria-label="طرق سريعة" className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white px-4">
      <details open={empty}>
        <summary className={summary}>أنشئ المنيو من صور أو من رابط</summary>
        <div className="pb-4">
          <ImportForm />
        </div>
      </details>
      <details>
        <summary className={summary}>الصق الأصناف من إكسل</summary>
        <ActionForm action={pasteItemsAction} className="flex flex-col gap-3 pb-4">
          <p className="text-zinc-600">الأعمدة بالترتيب: القسم، الاسم، السعر، ثم اختياريًا الاسم بالإنجليزي، الوصف، السعرات. انسخها من الجدول والصقها هنا.</p>
          <textarea name="table" required rows={6} aria-label="الجدول" placeholder={"قهوة ساخنة\tلاتيه\t16\tLatte"} className="input font-mono text-sm" />
          <button className="btn-primary min-h-11 self-start">أضف الأصناف</button>
        </ActionForm>
      </details>
      {!empty && (
        <Link href="/dashboard/menu/photos" className={summary}>
          أضف صور الأصناف دفعة واحدة
        </Link>
      )}
      {empty && sections.length > 0 && (
        <ActionForm action={addStarterSectionsAction} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <p>
            أقسام جاهزة لنشاطك: <span className="text-zinc-600">{sections.join("، ")}</span>
          </p>
          <button className="btn-secondary min-h-11">أضف الأقسام</button>
        </ActionForm>
      )}
    </section>
  );
}

function SectionBlock({ section, first, last, words }: { section: MenuSection; first: boolean; last: boolean; words: Map<string, string> }) {
  const texts = section.items.map((item) => words.get(item.id)!);
  const body = (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold">
          {section.nameAr} <span className="text-base font-normal text-zinc-600">({section.items.length})</span>
        </h2>
        <MoveButtons kind="section" id={section.id} name={section.nameAr} first={first} last={last} />
      </div>
      <div className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
        {section.items.length > 0 && (
          <ul className="divide-y divide-zinc-200">
            {section.items.map((item, n) => (
              <ItemRow key={item.id} item={item} words={words.get(item.id)!} first={n === 0} last={n === section.items.length - 1} />
            ))}
          </ul>
        )}
        <Link href={`/dashboard/menu/item/new?section=${section.id}`} prefetch={false} className="flex min-h-12 items-center px-4 font-semibold text-brand">
          أضف صنفاً في {section.nameAr}
        </Link>
        <details className="px-4">
          <summary className="flex min-h-12 cursor-pointer items-center text-zinc-700">عدّل اسم القسم أو احذفه</summary>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <ActionForm action={updateSectionAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="sectionId" value={section.id} />
              <input name="nameAr" required maxLength={80} defaultValue={section.nameAr} aria-label="اسم القسم بالعربي" className="input w-52" />
              <input name="nameEn" dir="ltr" maxLength={80} defaultValue={section.nameEn ?? ""} aria-label="اسم القسم بالإنجليزي" placeholder="English" className="input w-52" />
              <button className="btn-secondary min-h-11">حفظ</button>
            </ActionForm>
            <ActionForm action={deleteSectionAction} confirm={`حذف قسم «${section.nameAr}»؟`}>
              <input type="hidden" name="sectionId" value={section.id} />
              <button className="btn-link min-h-11 text-red-700">احذف القسم</button>
            </ActionForm>
          </div>
        </details>
      </div>
    </section>
  );
  return <Shown texts={texts}>{body}</Shown>;
}

async function MenuEditor() {
  const auth = await requireOwner();
  const sections = await getMenu(getPool(), auth.active.establishmentId);
  const words = new Map(sections.flatMap((s) => s.items.map((i) => [i.id, foldForSearch(`${i.nameAr} ${i.nameEn ?? ""} ${s.nameAr}`)] as const)));
  const list = (
    <div className="flex flex-col gap-8">
      {sections.map((section, i) => (
        <SectionBlock key={section.id} section={section} first={i === 0} last={i === sections.length - 1} words={words} />
      ))}
    </div>
  );
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-x-6">
        <h1 className="text-2xl font-bold">المنيو</h1>
        <div className="flex flex-wrap gap-x-5">
          <Link href="/dashboard/menu/qr" className="btn-link inline-flex min-h-11 items-center">
            باركود للطباعة
          </Link>
          <Link href={`/m/${auth.active.establishmentSlug}`} className="btn-link inline-flex min-h-11 items-center" target="_blank">
            شاهده كما يراه العميل
          </Link>
        </div>
      </header>

      <DraftsBanner sections={sections} />
      <QuickStart empty={sections.length === 0} sections={BUSINESS[auth.active.businessKind].sections} />

      {/* A short menu is read at a glance; a long one is searched. */}
      {words.size > 8 ? <MenuFilter index={[...words.values()]}>{list}</MenuFilter> : list}

      <section className="flex flex-col gap-3 rounded-2xl border border-dashed border-zinc-300 p-4">
        <h2 className="text-lg font-bold">قسم جديد</h2>
        <ActionForm action={createSectionAction} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">الاسم بالعربي</span>
            <input name="nameAr" required maxLength={80} className="input w-56" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">بالإنجليزي (اختياري)</span>
            <input name="nameEn" dir="ltr" maxLength={80} className="input w-56" />
          </label>
          <button className="btn-primary min-h-11">أضف القسم</button>
        </ActionForm>
      </section>
    </>
  );
}

export default function MenuPage() {
  return (
    <DashPage>
      <MenuEditor />
    </DashPage>
  );
}
