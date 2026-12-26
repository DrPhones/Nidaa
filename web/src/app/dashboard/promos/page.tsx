import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { DashPage, DashTitle } from "@/components/dash-page";
import { halalas } from "@/lib/cart";
import { formatPrice } from "@/lib/price";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listPromos, promoWorth, type Promo } from "@/server/promos";
import { deletePromoAction, togglePromoAction } from "./actions";
import { PromoForm } from "./promo-form";

export const metadata: Metadata = { title: "أكواد الخصم" };

function terms(p: Promo): string {
  const day = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeZone: "Asia/Riyadh" });
  return [
    halalas(p.minTotal) > 0 && `للطلبات من ${formatPrice(p.minTotal)}`,
    p.maxDiscount && `بحد أعلى ${formatPrice(p.maxDiscount)}`,
    p.endsAt && `حتى ${day.format(new Date(p.endsAt.getTime() - 1))}`,
  ]
    .filter(Boolean)
    .join("، ");
}

async function Promos() {
  const auth = await requireOwner();
  const promos = await listPromos(getPool(), auth.active.establishmentId);
  // The render is per request; the clock only labels a code that has ended.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  return (
    <>
      <DashTitle title="أكواد الخصم">يكتبها العميل عند الطلب من الجوال، ويُحسب الخصم من مجموع الطلب.</DashTitle>
      <PromoForm />
      {promos.length > 0 && (
        <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
          {promos.map((p) => {
            const ended = (p.endsAt && p.endsAt.getTime() <= now) || (p.maxUses !== null && p.uses >= p.maxUses);
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4">
                <div className="flex min-w-0 flex-col">
                  <span className="flex flex-wrap items-center gap-2">
                    <bdi className="font-mono text-lg font-bold">{p.code}</bdi>
                    <span className="font-medium">خصم {promoWorth(p)}</span>
                    {(ended || !p.active) && <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs font-medium">{ended ? "انتهى" : "متوقف"}</span>}
                  </span>
                  <span className="text-sm text-zinc-600">
                    استُخدم {p.uses}
                    {p.maxUses !== null && ` من ${p.maxUses}`}
                    {terms(p) && ` · ${terms(p)}`}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <ActionForm action={togglePromoAction}>
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="active" value={p.active ? "0" : "1"} />
                    <button className="btn-secondary min-h-11 py-2 text-sm">{p.active ? "أوقفه" : "شغّله"}</button>
                  </ActionForm>
                  <ActionForm action={deletePromoAction} confirm={`حذف الكود ${p.code}؟`}>
                    <input type="hidden" name="id" value={p.id} />
                    <button className="btn-link min-h-11 text-red-700">حذف</button>
                  </ActionForm>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function PromosPage() {
  return (
    <DashPage>
      <Promos />
    </DashPage>
  );
}
