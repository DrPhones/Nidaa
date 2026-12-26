import type { Metadata } from "next";
import { BranchTabs } from "@/components/branch-tabs";
import { DashPage, DashTitle } from "@/components/dash-page";
import { chooseBranch } from "@/server/branch-choice";
import { requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listStock } from "@/server/menu-options";
import { StockList } from "./stock-list";

export const metadata: Metadata = { title: "المتوفر والنافد" };

async function Stock({ searchParams }: PageProps<"/dashboard/stock">) {
  const [auth, { branch }] = await Promise.all([requireActive(), searchParams]);
  const { allowed, current } = await chooseBranch(auth, branch);
  if (!current) return <p>لا يوجد فرع متاح لحسابك. راجع المالك.</p>;
  const items = await listStock(getPool(), auth.active.establishmentId, current.id);
  return (
    <>
      <DashTitle title="المتوفر والنافد">
        علّم الصنف نافداً فيختفي زر طلبه من جوالات عملاء {allowed.length > 1 ? "هذا الفرع" : "المحل"} فوراً، ويرجع وحده مع بداية يوم العمل التالي.
      </DashTitle>
      <BranchTabs branches={allowed} current={current.id} path="/dashboard/stock" />
      {items.length === 0 ? <p className="text-zinc-600">لا أصناف منشورة بعد.</p> : <StockList key={current.id} items={items} branchId={current.id} />}
    </>
  );
}

export default function StockPage(props: PageProps<"/dashboard/stock">) {
  return (
    <DashPage>
      <Stock {...props} />
    </DashPage>
  );
}
