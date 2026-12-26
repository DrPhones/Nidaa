import type { Metadata } from "next";
import { DashPage, DashTitle } from "@/components/dash-page";
import { BUSINESS } from "@/lib/business-kind";
import { chooseBranch } from "@/server/branch-choice";
import { requireManager } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listScreens } from "@/server/tickets";
import { NewScreenForm } from "./new-screen-form";
import { ScreenActions } from "./screen-actions";

export const metadata: Metadata = { title: "الشاشات" };

async function Screens() {
  const auth = await requireManager();
  const station = BUSINESS[auth.active.businessKind].station.ar;
  const [{ allowed }, all] = await Promise.all([chooseBranch(auth, undefined), listScreens(getPool(), auth.active.establishmentId)]);
  const branchName = new Map(allowed.map((b) => [b.id, b.name]));
  const screens = all.filter((s) => branchName.has(s.branchId));
  const kind = { kitchen: station, waiting: "الصالة", counter: "أمام العميل" } as const;
  return (
    <>
      <DashTitle title="الشاشات">
        افتح رابط الشاشة على أي جهاز فيه متصفح: آيباد أو تلفزيون أو جوال قديم. لا تحتاج تسجيل دخول. إذا ضاع الرابط فاطلب رابطاً جديداً، وإذا تسرّب فألغِه فوراً.
      </DashTitle>
      <NewScreenForm branches={allowed} station={station} />
      {screens.length > 0 && (
        <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
          {screens.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 p-4">
              <div className="flex flex-col">
                <span className="font-medium">{s.name}</span>
                <span className="text-sm text-zinc-600">
                  {kind[s.kind]} · {branchName.get(s.branchId)}
                </span>
              </div>
              <ScreenActions screenId={s.id} name={s.name} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function ScreensPage() {
  return (
    <DashPage>
      <Screens />
    </DashPage>
  );
}
