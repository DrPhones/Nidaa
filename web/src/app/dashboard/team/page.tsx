import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { branchAddress, listBranchLocations } from "@/server/branch-location";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listBranchDetails, listStaff } from "@/server/staff";
import { removeStaffAction } from "./actions";
import { AddStaffForm, BranchForm, BranchLocationForm } from "./forms";

export const metadata: Metadata = { title: "الفريق والفروع" };

const ROLE = { owner: "مالك", branch_manager: "مدير فرع", cashier: "كاشير" } as const;

async function Team() {
  const auth = await requireOwner();
  const [branches, members, locations] = await Promise.all([
    listBranchDetails(getPool(), auth.active.establishmentId),
    listStaff(getPool(), auth.active.establishmentId),
    listBranchLocations(getPool(), auth.active.establishmentId),
  ]);
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  const location = new Map(locations.map((l) => [l.id, l]));
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-bold">الفريق</h1>
        <p className="text-sm text-zinc-600">
          أضف بريد الموظف واختر فرعه. يدخل برمز يصله على بريده، ويرى طلبات فرعه فقط. الإزالة تُنهي دخوله فوراً.
        </p>
        <AddStaffForm branches={branches} />
        <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between gap-3 p-3">
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-medium" dir="ltr">
                  {m.email}
                </span>
                <span className="text-sm text-zinc-600">
                  {ROLE[m.role]}
                  {m.branchId ? ` · ${branchName.get(m.branchId) ?? ""}` : ""}
                </span>
              </div>
              {m.role !== "owner" && (
                <ActionForm
                  action={removeStaffAction}
                  className="flex flex-col gap-1"
                  confirm={`إزالة ${m.email}؟ يتوقف دخوله فوراً.`}
                  confirmLabel="نعم، أزِل"
                >
                  <input type="hidden" name="userId" value={m.userId} />
                  <button className="btn-danger min-h-11">إزالة</button>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">الفروع</h2>
        <p className="text-sm text-zinc-600">
          يوم العمل يبدأ من الساعة التي تحددها (للمطاعم التي تعمل بعد منتصف الليل). التغيير يطبّق على الطلبات الجديدة.
          أضف رابط كل فرع في خرائط قوقل ليظهر عنوانه وموقعه لعملائك.
        </p>
        <ul className="flex flex-col gap-3">
          {branches.map((b) => {
            const saved = location.get(b.id);
            const address = saved && branchAddress(saved);
            return (
              <li key={b.id} className="rounded-xl border border-zinc-200 bg-white p-4">
                <BranchForm branch={b} />
                {saved && (
                  <div className="mt-4 flex flex-col gap-2 border-t border-zinc-200 pt-4">
                    <h3 className="font-semibold">موقع الفرع</h3>
                    {address || saved.mapsUrl ? (
                      <p className="flex flex-wrap items-center gap-x-3 text-sm text-zinc-700">
                        <span>{address ?? "لم يُكتب العنوان بعد."}</span>
                        {saved.mapsUrl && (
                          <a
                            href={saved.mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-link inline-flex min-h-11 items-center"
                          >
                            افتح في الخرائط
                          </a>
                        )}
                      </p>
                    ) : (
                      <p className="text-sm text-zinc-600">لم يُضف موقع هذا الفرع بعد.</p>
                    )}
                    <BranchLocationForm branch={saved} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-4">
          <BranchForm />
        </div>
      </section>
    </div>
  );
}

export default function TeamPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard" className="btn-link inline-flex min-h-11 items-center self-start">
        → لوحة التحكم
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <Team />
      </Suspense>
    </main>
  );
}
