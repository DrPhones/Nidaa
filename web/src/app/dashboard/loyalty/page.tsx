import type { Metadata } from "next";
import { DashPage, DashTitle } from "@/components/dash-page";
import { CARDS, arabicCount } from "@/lib/arabic-count";
import { requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { getProgram, loyaltyStats } from "@/server/loyalty";
import { ProgramForm } from "./program-form";
import { StaffRedeem } from "./staff-redeem";

export const metadata: Metadata = { title: "بطاقات العملاء" };

async function Loyalty() {
  const auth = await requireActive();
  const isOwner = auth.active.role === "owner";
  const [program, stats] = await Promise.all([getProgram(getPool(), auth.active.establishmentId), isOwner ? loyaltyStats(getPool(), auth.active.establishmentId, 90) : null]);
  return (
    <>
      <DashTitle title="بطاقات العملاء">
        العميل يأخذ بطاقته من المنيو أو من صفحة طلبه بدون رقم جوال، ويُضاف رصيده تلقائياً بعد استلام كل طلب.
      </DashTitle>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">صرف مكافأة</h2>
        <StaffRedeem />
      </section>
      {isOwner && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-bold">البرنامج</h2>
          <ProgramForm key={program?.kind ?? "new"} program={program} />
          {stats && stats.cards > 0 && (
            <p>
              {arabicCount(stats.cards, CARDS)}. استُخدم منها في آخر 90 يوماً {stats.activeCards}، ورجع أصحاب {stats.returning} منها أكثر من مرة، وصُرفت {stats.redemptions} مكافأة.
            </p>
          )}
        </section>
      )}
    </>
  );
}

export default function LoyaltyPage() {
  return (
    <DashPage>
      <Loyalty />
    </DashPage>
  );
}
