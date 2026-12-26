import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { DashPage, DashTitle } from "@/components/dash-page";
import { requireUser } from "@/server/dal";
import { closeAccountAction, leaveShopAction } from "./actions";

export const metadata: Metadata = { title: "حسابي" };

const ROLE_LABEL = { owner: "مالك", branch_manager: "مدير فرع", cashier: "كاشير" } as const;

async function Account() {
  const auth = await requireUser();
  return (
    <>
      <Link href={auth.active ? "/dashboard" : "/onboarding"} className="btn-link inline-flex min-h-11 items-center gap-1.5 self-start">
        <span aria-hidden="true">→</span> رجوع
      </Link>
      <DashTitle title="حسابي" />
      <p>
        تدخل بالبريد <bdi className="font-medium">{auth.email}</bdi>، ويصلك رمز جديد في كل مرة. لا توجد كلمة مرور.
      </p>
      {auth.memberships.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">منشآتك</h2>
          <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
            {auth.memberships.map((m) => (
              <li key={m.establishmentId} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <span className="flex flex-col">
                  <span className="font-medium">{m.establishmentName}</span>
                  <span className="text-sm text-zinc-600">{ROLE_LABEL[m.role]}</span>
                </span>
                <ActionForm action={leaveShopAction} className="flex flex-col gap-1" confirm={`الخروج من ${m.establishmentName}؟ يتوقف دخولك إليها فوراً.`} confirmLabel="نعم، اخرج">
                  <input type="hidden" name="establishmentId" value={m.establishmentId} />
                  <button className="btn-danger min-h-11">اخرج منها</button>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="flex flex-col gap-3 rounded-2xl border border-red-200 bg-white p-4 sm:p-5">
        <h2 className="text-lg font-bold">حذف الحساب</h2>
        <p className="text-zinc-700">يُحذف بريدك وجلسات دخولك. إذا كنت عضواً في منشأة فاخرج منها أولاً.</p>
        <ActionForm action={closeAccountAction} confirm="حذف حسابك نهائياً؟">
          <button disabled={auth.memberships.length > 0} className="btn-danger min-h-11">
            احذف حسابي
          </button>
        </ActionForm>
      </section>
    </>
  );
}

export default function AccountPage() {
  return (
    <DashPage>
      <Account />
    </DashPage>
  );
}
