import type { Metadata } from "next";
import Link from "next/link";
import { DashPage, DashTitle } from "@/components/dash-page";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { getMenu } from "@/server/menu";
import { PhotoBatch } from "./photo-batch";

export const metadata: Metadata = { title: "صور الأصناف" };

async function Photos() {
  const auth = await requireOwner();
  const sections = (await getMenu(getPool(), auth.active.establishmentId))
    .filter((s) => s.items.length > 0)
    .map((s) => ({ id: s.id, name: s.nameAr, items: s.items.map((i) => ({ id: i.id, nameAr: i.nameAr, nameEn: i.nameEn, hasPhoto: i.photoVersion !== null })) }));
  const items = sections.flatMap((s) => s.items);
  return (
    <>
      <Link href="/dashboard/menu" className="btn-link inline-flex min-h-11 items-center self-start">
        العودة للمنيو
      </Link>
      <DashTitle title="صور الأصناف">
        سمِّ كل ملف باسم صنفه، مثل «{items[0]?.nameAr ?? "لاتيه"}.jpg»، ثم اختر الصور كلها مرة واحدة. نطابقها بالأصناف، وتراجعها قبل الرفع.
      </DashTitle>
      {items.length === 0 ? (
        <p className="text-zinc-600">أضف أصناف المنيو أولاً.</p>
      ) : (
        <>
          <p className="text-zinc-700">
            أصناف لها صورة: {items.filter((i) => i.hasPhoto).length} من {items.length}
          </p>
          <PhotoBatch sections={sections} />
        </>
      )}
    </>
  );
}

export default function PhotosPage() {
  return (
    <DashPage>
      <Photos />
    </DashPage>
  );
}
