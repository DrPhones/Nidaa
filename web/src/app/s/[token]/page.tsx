import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getPool } from "@/server/db/pool";
import { toPublicScreenView } from "@/server/screen-public";
import { getScreenView } from "@/server/tickets";
import { ScreenLive } from "./screen-live";

export const metadata: Metadata = { title: "شاشة الطلبات", robots: { index: false, follow: false } };

async function Screen({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await getScreenView(getPool(), token);
  if (!view) notFound();
  return <ScreenLive token={token} initial={await toPublicScreenView(view)} />;
}

export default function ScreenPage({ params }: PageProps<"/s/[token]">) {
  return (
    <Suspense fallback={<p className="p-6 text-zinc-500">جارٍ التحميل…</p>}>
      <Screen params={params} />
    </Suspense>
  );
}
