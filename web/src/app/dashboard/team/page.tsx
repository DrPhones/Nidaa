import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { DashPage, DashTitle } from "@/components/dash-page";
import { branchAddress, listBranchLocations } from "@/server/branch-location";
import { requireManager } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listBranchDetails, listStaff, type StaffMember } from "@/server/staff";
import { closeBranchAction, removeStaffAction, reopenBranchAction } from "./actions";
import { AddStaffForm, BranchForm, BranchLocationForm, StaffRoleForm } from "./forms";

export const metadata: Metadata = { title: "الفريق والفروع" };

const ROLE = { owner: "مالك", branch_manager: "مدير فرع", cashier: "كاشير" } as const;

function Member({ member: m, branchName, branches, owner }: { member: StaffMember; branchName: string; branches: { id: string; name: string }[]; owner: boolean }) {
  return (
    <li className="flex flex-col gap-1 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <bdi className="truncate font-medium">{m.email}</bdi>
          <span className="text-sm text-zinc-600">
            {ROLE[m.role]}
            {branchName && ` · ${branchName}`}
          </span>
        </div>
        {m.role !== "owner" && (
          <ActionForm action={removeStaffAction} className="flex flex-col gap-1" confirm={`إزالة ${m.email}؟ يتوقف دخوله فوراً.`} confirmLabel="نعم، أزِل">
            <input type="hidden" name="userId" value={m.userId} />
            <button className="btn-danger min-h-11">إزالة</button>
          </ActionForm>
        )}
      </div>
      {owner && m.role !== "owner" && (
        <details>
          <summary className="btn-link flex min-h-11 cursor-pointer items-center">غيّر الدور أو الفرع</summary>
          <StaffRoleForm key={`${m.role}${m.branchId}`} userId={m.userId} role={m.role} branchId={m.branchId} branches={branches} />
        </details>
      )}
    </li>
  );
}

async function Team() {
  const auth = await requireManager();
  const owner = auth.active.role === "owner";
  const { establishmentId } = auth.active;
  const [allBranches, allMembers, locations] = await Promise.all([
    listBranchDetails(getPool(), establishmentId),
    listStaff(getPool(), establishmentId),
    owner ? listBranchLocations(getPool(), establishmentId) : Promise.resolve([]),
  ]);
  const name = new Map(allBranches.map((b) => [b.id, b.name]));
  const open = allBranches.filter((b) => !b.closed && (owner || b.id === auth.branchId));
  const closed = allBranches.filter((b) => b.closed);
  // A branch manager sees and manages the cashiers of their branch.
  const members = owner ? allMembers : allMembers.filter((m) => m.role === "cashier" && m.branchId === auth.branchId);
  const location = new Map(locations.map((l) => [l.id, l]));
  return (
    <>
      <section className="flex flex-col gap-4">
        <DashTitle title={owner ? "الفريق" : "موظفو الفرع"}>أضف بريد الموظف واختر فرعه. يدخل برمز يصله على بريده، ويرى طلبات فرعه فقط. الإزالة تُنهي دخوله فوراً.</DashTitle>
        <AddStaffForm branches={open} managers={owner} />
        {members.length > 0 && (
          <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
            {members.map((m) => (
              <Member key={m.userId} member={m} branchName={(m.branchId && name.get(m.branchId)) || ""} branches={open} owner={owner} />
            ))}
          </ul>
        )}
      </section>

      {owner && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">الفروع</h2>
          <p className="max-w-prose text-zinc-600">
            يوم العمل يبدأ من الساعة التي تحددها، لمن يعمل بعد منتصف الليل. التغيير يطبّق على الطلبات الجديدة. أضف رابط كل فرع في خرائط قوقل ليظهر عنوانه لعملائك.
          </p>
          <ul className="flex flex-col gap-3">
            {open.map((b) => {
              const saved = location.get(b.id);
              const address = saved && branchAddress(saved);
              return (
                <li key={b.id} className="rounded-2xl border border-zinc-200 bg-white p-4">
                  <BranchForm branch={b} />
                  {saved && (
                    <details className="mt-3 border-t border-zinc-200">
                      <summary className="flex min-h-12 cursor-pointer items-center font-medium">الموقع: {address ?? "لم يُضف بعد"}</summary>
                      <div className="flex flex-col gap-2 pb-2">
                        {saved.mapsUrl && (
                          <a href={saved.mapsUrl} target="_blank" rel="noopener noreferrer" className="btn-link inline-flex min-h-11 items-center self-start">
                            افتح في الخرائط
                          </a>
                        )}
                        <BranchLocationForm branch={saved} />
                      </div>
                    </details>
                  )}
                  {open.length > 1 && (
                    <ActionForm
                      action={closeBranchAction}
                      className="border-t border-zinc-200 pt-2"
                      confirm={`إغلاق ${b.name}؟ يختفي عن العملاء، ويتوقف دخول موظفيه وشاشاته. تبقى طلباته في التقارير.`}
                      confirmLabel="نعم، أغلقه"
                    >
                      <input type="hidden" name="branchId" value={b.id} />
                      <button className="btn-link min-h-11 text-red-700">أغلق الفرع</button>
                    </ActionForm>
                  )}
                </li>
              );
            })}
          </ul>
          {closed.length > 0 && (
            <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
              {closed.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <span>
                    <span className="font-medium">{b.name}</span> <span className="text-zinc-600">مغلق</span>
                  </span>
                  <ActionForm action={reopenBranchAction}>
                    <input type="hidden" name="branchId" value={b.id} />
                    <button className="btn-secondary min-h-11 py-2">أعد فتحه</button>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          <div className="rounded-2xl border border-dashed border-zinc-300 p-4">
            <BranchForm />
          </div>
        </section>
      )}
    </>
  );
}

export default function TeamPage() {
  return (
    <DashPage>
      <Team />
    </DashPage>
  );
}
