import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { listApiKeys } from "@/server/api-keys";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listBranches } from "@/server/establishments";
import { revokeApiKeyAction } from "./actions";
import { NewKeyForm } from "./new-key-form";

export const metadata: Metadata = { title: "مفاتيح الربط | نداء" };

const dateFormat = new Intl.DateTimeFormat("ar-SA", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

async function ApiKeys() {
  const auth = await requireOwner();
  const [branches, keys] = await Promise.all([
    listBranches(getPool(), auth.active.establishmentId),
    listApiKeys(getPool(), auth.active.establishmentId),
  ]);
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-bold">مفاتيح الربط مع الكاشير</h1>
      <p className="text-sm text-zinc-600">
        يستخدمها نظام الكاشير لإنشاء الطلبات وتعليمها «جاهز» تلقائياً. مفتاح التجربة لا يرن أي جوال ولا يظهر على
        الشاشات. ألغِ أي مفتاح تشك أنه تسرّب فوراً.{" "}
        <a href="/api/v1/openapi.json" target="_blank" className="btn-link">
          وثائق الـ API
        </a>
      </p>
      <NewKeyForm branches={branches} />
      <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
        {keys.map((k) => (
          <li key={k.id} className="flex items-center justify-between gap-3 p-3">
            <div className="flex flex-col">
              <span className="font-medium">
                {k.name}
                {k.isTest && <span className="ms-2 rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800">تجربة</span>}
              </span>
              <span className="text-sm text-zinc-600">
                <code dir="ltr">{k.prefix}…</code> · {k.branchId ? branchName.get(k.branchId) : "كل الفروع"} ·{" "}
                {k.lastUsedAt ? `آخر استخدام ${dateFormat.format(k.lastUsedAt)}` : "لم يُستخدم بعد"}
              </span>
            </div>
            <ActionForm action={revokeApiKeyAction} className="flex flex-col gap-1">
              <input type="hidden" name="keyId" value={k.id} />
              <button className="btn-danger">إلغاء المفتاح</button>
            </ActionForm>
          </li>
        ))}
        {keys.length === 0 && <li className="p-3 text-sm text-zinc-500">لا مفاتيح بعد.</li>}
      </ul>
    </div>
  );
}

export default function ApiKeysPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard" className="btn-link self-start">
        → لوحة التحكم
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <ApiKeys />
      </Suspense>
    </main>
  );
}
