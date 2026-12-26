import { Suspense, type ReactNode } from "react";

/** The frame of every dashboard page: its width, and a quiet placeholder while it loads. */
export function DashPage({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className={`mx-auto flex w-full ${wide ? "max-w-6xl" : "max-w-3xl"} flex-1 flex-col gap-6 p-4 sm:p-6 lg:py-8`}>
      <Suspense
        fallback={
          <div role="status" className="flex flex-col gap-4 motion-safe:animate-pulse">
            <span className="sr-only">جارٍ التحميل…</span>
            <div className="h-8 w-40 rounded-lg bg-zinc-200" />
            <div className="h-28 rounded-xl bg-zinc-100" />
            <div className="h-28 rounded-xl bg-zinc-100" />
          </div>
        }
      >
        {children}
      </Suspense>
    </main>
  );
}

export function DashTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="text-2xl font-bold">{title}</h1>
      {children && <p className="max-w-prose text-pretty text-zinc-600">{children}</p>}
    </header>
  );
}
