import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DashPage, DashTitle } from "@/components/dash-page";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { getMenu } from "@/server/menu";
import { ItemEditor } from "../../item-row";

export const metadata: Metadata = { title: "تعديل صنف" };

async function EditItem({ params }: PageProps<"/dashboard/menu/item/[id]">) {
  const [auth, { id }] = await Promise.all([requireOwner(), params]);
  // Only this shop's items are in its menu, so another shop's id is simply not found.
  const sections = await getMenu(getPool(), auth.active.establishmentId);
  const item = sections.flatMap((s) => s.items).find((i) => i.id === id);
  if (!item) notFound();
  return (
    <>
      <Link href="/dashboard/menu" className="btn-link inline-flex min-h-11 items-center self-start">
        العودة للمنيو
      </Link>
      <DashTitle title={item.nameAr} />
      <ItemEditor item={item} sections={sections} />
    </>
  );
}

export default function EditItemPage(props: PageProps<"/dashboard/menu/item/[id]">) {
  return (
    <DashPage>
      <EditItem {...props} />
    </DashPage>
  );
}
