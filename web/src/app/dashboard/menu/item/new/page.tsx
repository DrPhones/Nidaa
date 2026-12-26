import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { DashPage, DashTitle } from "@/components/dash-page";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { getMenu } from "@/server/menu";
import { createItemAction } from "../../actions";
import { ItemFields } from "../../item-row";

export const metadata: Metadata = { title: "صنف جديد" };

async function NewItem({ searchParams }: PageProps<"/dashboard/menu/item/new">) {
  const [auth, { section }] = await Promise.all([requireOwner(), searchParams]);
  const sections = await getMenu(getPool(), auth.active.establishmentId);
  // An item needs a section to be in.
  if (sections.length === 0) redirect("/dashboard/menu");
  const chosen = sections.find((s) => s.id === section) ?? sections[0];
  return (
    <>
      <Link href="/dashboard/menu" className="btn-link inline-flex min-h-11 items-center self-start">
        العودة للمنيو
      </Link>
      <DashTitle title="صنف جديد">يُحفظ كمسودة حتى تنشره. تستطيع إضافة صنف بعد آخر من هنا.</DashTitle>
      <ActionForm action={createItemAction} className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
        <ItemFields sections={sections} sectionId={chosen.id} />
        <button className="btn-primary min-h-11 self-start">أضف الصنف</button>
      </ActionForm>
    </>
  );
}

export default function NewItemPage(props: PageProps<"/dashboard/menu/item/new">) {
  return (
    <DashPage>
      <NewItem {...props} />
    </DashPage>
  );
}
