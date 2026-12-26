import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { formatPrice } from "@/lib/price";
import { ALLERGEN_LABELS, ALLERGENS, BADGE_LABELS, BADGES, type MenuGroup, type MenuItem, type MenuOption, type MenuSection } from "@/server/menu";
import {
  addOptionAction,
  deleteGroupAction,
  deleteItemAction,
  deleteOptionAction,
  saveGroupAction,
  togglePublishedAction,
  toggleSoldOutAction,
  updateItemAction,
  updateOptionAction,
} from "./actions";
import { ItemPhoto } from "./item-photo";
import { Shown } from "./menu-filter";
import { MoveButtons } from "./move-buttons";

export function ItemFields({ sections, item, sectionId }: { sections: MenuSection[]; item?: MenuItem; sectionId: string }) {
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
        <span className="text-sm font-medium">الوصف بالعربي (اختياري)</span>
        <textarea name="descriptionAr" maxLength={500} rows={2} defaultValue={item?.descriptionAr ?? ""} className="input" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">الوصف بالإنجليزي (اختياري)</span>
        <textarea name="descriptionEn" dir="ltr" maxLength={500} rows={2} defaultValue={item?.descriptionEn ?? ""} className="input" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">السعر (ريال)</span>
        <input name="price" required inputMode="decimal" dir="ltr" defaultValue={item?.price} className="input" placeholder="25.50" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">السعرات الحرارية (اختياري)</span>
        <input name="calories" inputMode="numeric" dir="ltr" defaultValue={item?.calories ?? ""} className="input" />
      </label>
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 text-sm font-medium">علامات تظهر على الصنف</legend>
        <div className="flex flex-wrap gap-x-5">
          {BADGES.map((b) => (
            <label key={b} className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="badges" value={b} defaultChecked={item?.badges.includes(b)} className="h-5 w-5 accent-brand" />
              {BADGE_LABELS[b].ar}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 text-sm font-medium">مسببات الحساسية</legend>
        <div className="flex flex-wrap gap-x-5">
          {ALLERGENS.map((a) => (
            <label key={a} className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="allergens" value={a} defaultChecked={item?.allergens.includes(a)} className="h-5 w-5 accent-brand" />
              {ALLERGEN_LABELS[a]}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

const priceOf = (o: MenuOption) => (o.kind === "size" ? formatPrice(o.price) : Number(o.price) === 0 ? "بلا زيادة" : `+${formatPrice(o.price)}`);

/** Sizes, add-ons or one group's choices, each with its own edit form. */
function Options({ options }: { options: MenuOption[] }) {
  return (
    <ul className="divide-y divide-zinc-200">
      {options.map((o, i) => (
        <li key={o.id} className="flex items-start gap-1">
          <details className="min-w-0 flex-1">
            <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3">
              <span className="font-medium">{o.nameAr}</span>
              <bdi className="text-sm text-zinc-600">{priceOf(o)}</bdi>
            </summary>
            <div className="flex flex-wrap items-end gap-3 pb-3">
              <ActionForm action={updateOptionAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="optionId" value={o.id} />
                <input name="nameAr" required maxLength={60} defaultValue={o.nameAr} aria-label="الاسم بالعربي" className="input w-36" />
                <input name="nameEn" dir="ltr" maxLength={60} defaultValue={o.nameEn ?? ""} aria-label="الاسم بالإنجليزي" placeholder="English" className="input w-36" />
                <input name="price" inputMode="decimal" dir="ltr" defaultValue={o.price} aria-label="السعر" className="input w-24" />
                <button className="btn-secondary min-h-11">حفظ</button>
              </ActionForm>
              <ActionForm action={deleteOptionAction} confirm={`حذف «${o.nameAr}»؟`}>
                <input type="hidden" name="optionId" value={o.id} />
                <button className="btn-link min-h-11 text-red-700">حذف</button>
              </ActionForm>
            </div>
          </details>
          <MoveButtons kind="option" id={o.id} name={o.nameAr} first={i === 0} last={i === options.length - 1} />
        </li>
      ))}
    </ul>
  );
}

function AddOption({ itemId, kind, groupId, example }: { itemId: string; kind: MenuOption["kind"]; groupId?: string; example: [string, string] }) {
  return (
    <ActionForm action={addOptionAction} className="flex flex-wrap items-end gap-2 py-2">
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="kind" value={kind} />
      {groupId && <input type="hidden" name="groupId" value={groupId} />}
      <label className="flex flex-col gap-1">
        <span className="text-sm">الاسم</span>
        <input name="nameAr" required maxLength={60} placeholder={example[0]} className="input w-36" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm">بالإنجليزي</span>
        <input name="nameEn" dir="ltr" maxLength={60} placeholder={example[1]} className="input w-36" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm">{kind === "size" ? "سعر الحجم" : "الزيادة"}</span>
        <input name="price" required={kind !== "choice"} inputMode="decimal" dir="ltr" placeholder={kind === "size" ? "18" : "0"} className="input w-24" />
      </label>
      <button className="btn-secondary min-h-11">أضف</button>
    </ActionForm>
  );
}

function GroupFields({ group }: { group?: MenuGroup }) {
  return (
    <>
      <label className="flex flex-col gap-1">
        <span className="text-sm">السؤال</span>
        <input name="nameAr" required maxLength={60} defaultValue={group?.nameAr} placeholder="نوع الحليب" className="input w-44" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm">بالإنجليزي</span>
        <input name="nameEn" dir="ltr" maxLength={60} defaultValue={group?.nameEn ?? ""} placeholder="Milk" className="input w-40" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm">أكثر عدد يختاره</span>
        <input name="maxChoices" inputMode="numeric" dir="ltr" maxLength={2} defaultValue={group?.maxChoices ?? 1} className="input w-20 text-center" />
      </label>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" name="required" defaultChecked={group?.required ?? true} className="h-5 w-5 accent-brand" />
        إجباري
      </label>
    </>
  );
}

/** Everything the customer chooses about the item: its size, questions such as the kind of milk, and paid extras. */
function Choices({ item }: { item: MenuItem }) {
  const sizes = item.options.filter((o) => o.kind === "size");
  const addons = item.options.filter((o) => o.kind === "addon");
  const block = "flex flex-col gap-1 border-t border-zinc-200 pt-3";
  return (
    <div className="flex flex-col gap-4 pt-2">
      <section className={block}>
        <h4 className="font-semibold">الأحجام</h4>
        <p className="text-sm text-zinc-600">سعر كل حجم كاملاً. سعر الصنف نفسه يظهر كحجم «عادي».</p>
        <Options options={sizes} />
        <AddOption itemId={item.id} kind="size" example={["كبير", "Large"]} />
      </section>
      {item.groups.map((group, i) => (
        <section key={group.id} className={block}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="font-semibold">{group.nameAr}</h4>
              <p className="text-sm text-zinc-600">
                {group.required ? "إجباري" : "اختياري"}، يختار {group.maxChoices === 1 ? "واحداً" : `حتى ${group.maxChoices}`}
              </p>
            </div>
            <MoveButtons kind="group" id={group.id} name={group.nameAr} first={i === 0} last={i === item.groups.length - 1} />
          </div>
          <Options options={group.choices} />
          <AddOption itemId={item.id} kind="choice" groupId={group.id} example={["شوفان", "Oat"]} />
          <details>
            <summary className="btn-link flex min-h-11 cursor-pointer items-center">عدّل السؤال</summary>
            <div className="flex flex-wrap items-end gap-3 pb-2">
              <ActionForm action={saveGroupAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="groupId" value={group.id} />
                <GroupFields group={group} />
                <button className="btn-secondary min-h-11">حفظ</button>
              </ActionForm>
              <ActionForm action={deleteGroupAction} confirm={`حذف «${group.nameAr}» وكل اختياراته؟`}>
                <input type="hidden" name="groupId" value={group.id} />
                <button className="btn-link min-h-11 text-red-700">حذف السؤال</button>
              </ActionForm>
            </div>
          </details>
        </section>
      ))}
      <section className={block}>
        <h4 className="font-semibold">سؤال جديد للعميل</h4>
        <p className="text-sm text-zinc-600">مثل نوع الحليب، أو درجة السكر، أو درجة استواء اللحم.</p>
        <ActionForm action={saveGroupAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="itemId" value={item.id} />
          <GroupFields />
          <button className="btn-secondary min-h-11">أضف السؤال</button>
        </ActionForm>
      </section>
      <section className={block}>
        <h4 className="font-semibold">إضافات بمبلغ</h4>
        <Options options={addons} />
        <AddOption itemId={item.id} kind="addon" example={["جبنة إضافية", "Extra cheese"]} />
      </section>
    </div>
  );
}

/** Everything about one item. On a page of its own: hundreds of these forms on the menu's page made it tens of megabytes. */
export function ItemEditor({ item, sections }: { item: MenuItem; sections: MenuSection[] }) {
  const block = "flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5";
  return (
    <>
      <ActionForm action={updateItemAction} className={block}>
        <input type="hidden" name="itemId" value={item.id} />
        <ItemFields sections={sections} item={item} sectionId={item.sectionId} />
        <button className="btn-primary min-h-11 self-start">حفظ</button>
      </ActionForm>
      <section className={block}>
        <h2 className="text-lg font-bold">الصورة</h2>
        <ItemPhoto itemId={item.id} name={item.nameAr} version={item.photoVersion} />
      </section>
      <section className={block}>
        <h2 className="text-lg font-bold">الأحجام والاختيارات والإضافات</h2>
        <Choices item={item} />
      </section>
      <ActionForm action={deleteItemAction} className="flex flex-col gap-1" confirm={`حذف «${item.nameAr}» من المنيو؟`}>
        <input type="hidden" name="itemId" value={item.id} />
        <button className="btn-link min-h-11 self-start text-red-700">احذف الصنف</button>
      </ActionForm>
    </>
  );
}

/** One line of the menu's list: what the owner changes in the middle of a day, and the way to everything else. */
export function ItemRow({ item, words, first, last }: { item: MenuItem; words: string; first: boolean; last: boolean }) {
  const published = item.status === "published";
  return (
    <Shown as="li" texts={[words]} className="flex flex-col gap-2 p-4">
      <div className="flex items-start gap-3">
        {item.photoVersion !== null && (
          // eslint-disable-next-line @next/next/no-img-element -- the shop's own small photo, served by our route
          <img src={`/dashboard/menu/photo/${item.id}?v=${item.photoVersion}`} alt="" width={56} height={56} loading="lazy" className="h-14 w-14 shrink-0 rounded-lg bg-zinc-100 object-cover" />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold">{item.nameAr}</span>
          <bdi className="text-zinc-700">{formatPrice(item.price)}</bdi>
          <span className="mt-1 flex flex-wrap gap-1.5 text-xs font-medium empty:hidden">
            {!published && <span className="rounded-full bg-zinc-200 px-2 py-0.5">مسودة</span>}
            {item.soldOut && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">نفد اليوم</span>}
            {item.priceNeedsReview && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">السعر يحتاج مراجعة</span>}
            {item.badges.map((b) => (
              <span key={b} className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-900">
                {BADGE_LABELS[b].ar}
              </span>
            ))}
          </span>
        </div>
        <MoveButtons kind="item" id={item.id} name={item.nameAr} first={first} last={last} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {/* Not fetched ahead: a long menu would ask for hundreds of pages nobody opens. */}
        <Link href={`/dashboard/menu/item/${item.id}`} prefetch={false} aria-label={`عدّل ${item.nameAr}`} className="btn-secondary inline-flex min-h-11 items-center px-3 py-2 text-sm">
          تعديل
        </Link>
        <ActionForm action={togglePublishedAction} className="flex flex-col gap-1">
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="publish" value={published ? "0" : "1"} />
          <button className={`${published ? "btn-secondary" : "btn-primary"} min-h-11 px-3 py-2 text-sm`}>{published ? "إخفاء" : "نشر"}</button>
        </ActionForm>
        <ActionForm action={toggleSoldOutAction} className="flex flex-col gap-1">
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="soldOut" value={item.soldOut ? "0" : "1"} />
          <button className="btn-secondary min-h-11 px-3 py-2 text-sm">{item.soldOut ? "متوفر" : "نفد اليوم"}</button>
        </ActionForm>
      </div>
    </Shown>
  );
}
