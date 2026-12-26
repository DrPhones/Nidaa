import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { BranchTabs } from "@/components/branch-tabs";
import { DashPage, DashTitle } from "@/components/dash-page";
import { PrintIcon } from "@/components/icons";
import { chooseBranch } from "@/server/branch-choice";
import { getBranchSettings } from "@/server/branch-settings";
import { requireManager } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listTables } from "@/server/tables";
import { addTableAction, addTableRangeAction, removeTableAction, renameTableAction } from "./actions";

export const metadata: Metadata = { title: "الطاولات" };

async function Tables({ searchParams }: PageProps<"/dashboard/tables">) {
  const [auth, { branch }] = await Promise.all([requireManager(), searchParams]);
  const { allowed, current } = await chooseBranch(auth, branch);
  if (!current) return <p>لا يوجد فرع متاح لحسابك. راجع المالك.</p>;
  const [tables, settings] = await Promise.all([listTables(getPool(), auth.active.establishmentId, current.id), getBranchSettings(getPool(), auth.active.establishmentId, current.id)]);
  const takesTableOrders = settings?.ordersEnabled && settings.orderTypes.includes("table");
  return (
    <>
      <DashTitle title="الطاولات">
        لكل طاولة باركود خاص: يعرف منه النظام الطاولة، فيطلب العميل منها، وينادي الموظف، ويطلب الحساب.
      </DashTitle>
      <BranchTabs branches={allowed} current={current.id} path="/dashboard/tables" />
      {!takesTableOrders && tables.length > 0 && (
        <p className="rounded-xl bg-amber-100 px-4 py-3 text-amber-950">
          الطلب من الطاولة متوقف في هذا الفرع، فالباركود يفتح المنيو وينادي الموظف فقط.{" "}
          <Link href={`/dashboard/ordering?branch=${current.id}`} className="font-medium underline underline-offset-4">
            شغّل الطلب من الطاولة
          </Link>
        </p>
      )}

      <section className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-4">
        <ActionForm action={addTableRangeAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="branchId" value={current.id} />
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">من رقم</span>
            <input name="from" inputMode="numeric" dir="ltr" maxLength={3} defaultValue={tables.length === 0 ? "1" : ""} required className="input w-20 text-center" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">إلى رقم</span>
            <input name="to" inputMode="numeric" dir="ltr" maxLength={3} required className="input w-20 text-center" placeholder="20" />
          </label>
          <button className="btn-primary min-h-11">أضف الطاولات</button>
        </ActionForm>
        <details>
          <summary className="btn-link flex min-h-11 cursor-pointer items-center">أضف طاولة باسم، مثل «جلسة خارجية 1»</summary>
          <ActionForm action={addTableAction} className="mt-1 flex flex-wrap items-end gap-3">
            <input type="hidden" name="branchId" value={current.id} />
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">اسم الطاولة</span>
              <input name="label" required maxLength={20} className="input w-56" />
            </label>
            <button className="btn-secondary min-h-11">أضفها</button>
          </ActionForm>
        </details>
      </section>

      {tables.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">الطاولات ({tables.length})</h2>
            <Link href={`/dashboard/tables/print?branch=${current.id}`} className="btn-primary inline-flex min-h-11 items-center gap-2">
              <PrintIcon />
              اطبع الباركود
            </Link>
          </div>
          <ul className="grid gap-x-6 divide-zinc-200 rounded-2xl border border-zinc-200 bg-white px-4 sm:grid-cols-2">
            {tables.map((table) => (
              <li key={table.id} className="border-b border-zinc-200 py-1 last:border-b-0">
                <details>
                  <summary className="flex min-h-11 cursor-pointer items-center font-medium">طاولة {table.label}</summary>
                  <div className="flex flex-col gap-2 pb-3">
                    <ActionForm action={renameTableAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="branchId" value={current.id} />
                      <input type="hidden" name="tableId" value={table.id} />
                      <input name="label" required maxLength={20} defaultValue={table.label} aria-label={`اسم الطاولة ${table.label}`} className="input w-40" />
                      <button className="btn-secondary min-h-11 py-2">غيّر الاسم</button>
                    </ActionForm>
                    <div className="flex flex-wrap items-center gap-4">
                      <Link href={`/m/${auth.active.establishmentSlug}?t=${table.code}`} target="_blank" className="btn-link inline-flex min-h-11 items-center">
                        افتح منيو الطاولة
                      </Link>
                      <ActionForm action={removeTableAction} confirm={`حذف الطاولة ${table.label}؟ يتوقف باركودها المطبوع فوراً.`}>
                        <input type="hidden" name="branchId" value={current.id} />
                        <input type="hidden" name="tableId" value={table.id} />
                        <button className="btn-link min-h-11 text-red-700">حذف</button>
                      </ActionForm>
                    </div>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function TablesPage(props: PageProps<"/dashboard/tables">) {
  return (
    <DashPage>
      <Tables {...props} />
    </DashPage>
  );
}
