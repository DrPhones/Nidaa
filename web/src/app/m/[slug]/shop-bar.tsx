"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { BellIcon, CardIcon, ReceiptIcon, TableIcon } from "@/components/icons";
import { openLine } from "@/lib/customer-text";
import type { TicketStatus } from "@/server/tickets";
import { menuVisitKey } from "@/app/t/[token]/back-to-menu";
import { useMenu } from "./cart";
import { useHydrated, type SentOrder } from "./store";

/** Under the shop's name: where the customer is, whether the shop is open, and what they can do besides reading. */
export function ShopBar({ width }: { width: string }) {
  const { slug, ordering, branch, lang, t } = useMenu();
  const visit = ordering?.table ? `?t=${ordering.table.code}` : branch && ordering!.branches.length > 1 ? `?b=${branch.id}` : "";
  useEffect(() => {
    sessionStorage.setItem(menuVisitKey(slug), visit);
  }, [slug, visit]);
  if (!ordering) return null;
  const { table, branches, loyalty } = ordering;
  const several = !table && branches.length > 1;
  if (!table && !loyalty && branches.length === 0) return null;
  return (
    <div className={`mx-auto flex w-full ${width} flex-col gap-3 px-4 pt-4`}>
      {table ? <AtTable table={table} /> : null}
      {several && <BranchPicker />}
      {branch && !table && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-zinc-700">
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${branch.state.open && !branch.paused ? "bg-emerald-500" : "bg-amber-500"}`} />
          {branch.paused && branch.state.open ? t.pausedNow : openLine(lang, branch.state)}
        </p>
      )}
      <MyOrders />
      {loyalty && <CardOffer />}
    </div>
  );
}

function AtTable({ table }: { table: { code: string; label: string } }) {
  const { slug, t } = useMenu();
  const hydrated = useHydrated();
  const [state, setState] = useState<{ kind: "waiter" | "bill"; is: "sending" | "sent" | "failed" } | null>(null);

  async function call(kind: "waiter" | "bill") {
    setState({ kind, is: "sending" });
    try {
      const response = await fetch(`/api/m/${slug}/call`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: table.code, kind }) });
      setState({ kind, is: response.ok ? "sent" : "failed" });
    } catch {
      setState({ kind, is: "failed" });
    }
  }

  const button = "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-surface px-3 font-medium text-zinc-900 hover:border-brand disabled:opacity-60";
  return (
    <section aria-label={t.table(table.label)} className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-surface p-3">
      <p className="flex items-center gap-2 font-bold text-zinc-900">
        <TableIcon size={22} className="shrink-0 text-brand" />
        {t.table(table.label)}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!hydrated || state?.is === "sending"} onClick={() => call("waiter")} className={button}>
          <BellIcon />
          {t.callWaiter}
        </button>
        <button type="button" disabled={!hydrated || state?.is === "sending"} onClick={() => call("bill")} className={button}>
          <ReceiptIcon />
          {t.askBill}
        </button>
      </div>
      <p role="status" className={`text-sm font-medium empty:hidden ${state?.is === "failed" ? "text-red-700" : "text-emerald-700 [.menu-dark_&]:text-emerald-400"}`}>
        {state?.is === "sent" ? (state.kind === "waiter" ? t.called : t.billAsked) : state?.is === "failed" ? t.networkError : ""}
      </p>
    </section>
  );
}

function BranchPicker() {
  const { ordering, branch, slug, t } = useMenu();
  return (
    <nav aria-label={t.chooseBranch} className="flex flex-col gap-2">
      <span className="text-sm font-medium text-zinc-700">{t.chooseBranch}</span>
      <div className="flex flex-wrap gap-2">
        {ordering!.branches.map((b) => (
          <Link
            key={b.id}
            href={`/m/${slug}?b=${b.id}`}
            replace
            scroll={false}
            aria-current={b.id === branch?.id ? "true" : undefined}
            className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium ${b.id === branch?.id ? "border-brand bg-brand text-on-brand" : "border-zinc-300 bg-surface text-zinc-800 hover:border-brand"}`}
          >
            {b.name}
          </Link>
        ))}
      </div>
    </nav>
  );
}

type LiveOrder = SentOrder & { status: TicketStatus; orderType: "pickup" | "table" | "car" };

/** Orders sent from this browser in the last hours that are still on their way. */
function MyOrders() {
  const { orders, t } = useMenu();
  const [live, setLive] = useState<LiveOrder[]>([]);
  useEffect(() => {
    if (orders.length === 0) return;
    let stopped = false;
    const read = async () => {
      const found = await Promise.all(
        orders.map(async (order): Promise<LiveOrder | null> => {
          try {
            const response = await fetch(`/api/t/${order.token}`, { cache: "no-store" });
            if (!response.ok) return null;
            const body = (await response.json()) as Pick<LiveOrder, "status" | "orderType">;
            return { ...order, status: body.status, orderType: body.orderType };
          } catch {
            return null;
          }
        }),
      );
      if (!stopped) setLive(found.filter((o): o is LiveOrder => o !== null && o.status !== "handed_over" && o.status !== "cancelled"));
    };
    void read();
    const timer = setInterval(read, 15_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [orders]);
  if (live.length === 0) return null;
  return (
    <ul aria-label={t.myOrders} className="flex flex-col gap-2">
      {live.map((order) => {
        const ready = order.status === "ready" || order.status === "seen";
        return (
          <li key={order.token}>
            <Link href={`/t/${order.token}`} className={`flex min-h-12 flex-wrap items-center justify-between gap-x-3 rounded-2xl px-4 py-2 font-medium ${ready ? "bg-brand text-on-brand" : "border border-zinc-200 bg-surface text-zinc-900"}`}>
              <span>{t.orderShort(order.number)}</span>
              <span className="text-sm">{order.status === "placed" || order.status === "waiting" ? t.status[order.status] : t.status.ready[order.orderType]}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const cardKey = (slug: string) => `nidaa_card:${slug}`;

/** The customer's stamp or points card: theirs if this browser has one, else an offer to take one before ordering. */
function CardOffer() {
  const { slug, ordering, t } = useMenu();
  const router = useRouter();
  const [state, setState] = useState<"idle" | "making" | "failed">("idle");
  const saved = useSyncExternalStore(
    () => () => {},
    () => localStorage.getItem(cardKey(slug)),
    () => null,
  );
  const loyalty = ordering!.loyalty!;

  async function open() {
    if (saved) {
      router.push(`/c/${slug}/${saved}`);
      return;
    }
    setState("making");
    try {
      const response = await fetch(`/api/m/${slug}/card`, { method: "POST" });
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as { cardToken: string; cardUrl: string };
      localStorage.setItem(cardKey(slug), body.cardToken);
      router.push(body.cardUrl);
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={open} disabled={state === "making"} className="flex min-h-14 items-center gap-3 rounded-2xl border border-zinc-200 bg-surface px-4 py-2 text-start hover:border-brand disabled:opacity-60">
        <CardIcon size={24} className="shrink-0 text-brand" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold text-zinc-900">{t.cardOffer[loyalty.kind](loyalty.required, loyalty.reward)}</span>
          <span className="text-sm text-zinc-600">{saved ? t.viewCard : `${t.getCard}: ${t.getCardHint}`}</span>
        </span>
      </button>
      {state === "failed" && (
        <p role="alert" className="text-sm text-red-700">
          {t.networkError}
        </p>
      )}
    </div>
  );
}
