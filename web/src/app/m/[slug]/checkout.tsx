"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BagIcon, CarIcon, TableIcon } from "@/components/icons";
import type { OrderType } from "@/lib/business-kind";
import type { OrderProblem } from "@/lib/customer-text";
import { openLine } from "@/lib/customer-text";
import { Stepper, useMenu } from "./cart";
import { SheetHeader } from "./sheet";

const WAITS = [15, 30, 45, 60, 90] as const;
const TYPE_ICON: Record<OrderType, typeof BagIcon> = { pickup: BagIcon, table: TableIcon, car: CarIcon };

/** What the customer typed last time in this browser, so a regular does not retype their name and car. */
const REMEMBERED = "customer";
type Remembered = { name?: string; car?: string };
function remembered(): Remembered {
  try {
    const saved = JSON.parse(localStorage.getItem(REMEMBERED) ?? "{}") as Remembered;
    return { name: typeof saved.name === "string" ? saved.name.slice(0, 60) : "", car: typeof saved.car === "string" ? saved.car.slice(0, 80) : "" };
  } catch {
    return {};
  }
}

type Promo = { code: string; discount: number };

/** The cart, then the order's details, in one sheet. */
export function CartSheet({ titleId, onClose }: { titleId: string; onClose: () => void }) {
  const { cart, branch, ordering, dropped, t, lang, money, setQuantity, clear } = useMenu();
  const [step, setStep] = useState<"cart" | "details">("cart");
  const [asking, setAsking] = useState(false);
  const canOrder = branch !== null && !branch.paused && branch.state.open;
  if (step === "details" && canOrder) return <OrderForm titleId={titleId} onClose={onClose} onBack={() => setStep("cart")} />;

  // Why this cart cannot be sent from the phone, when it cannot.
  const why = !ordering || ordering.branches.length === 0 ? t.cartOnly : !branch ? t.chooseBranch : branch.paused ? t.pausedNow : !branch.state.open ? openLine(lang, branch.state) : null;

  return (
    <>
      <SheetHeader id={titleId} title={t.cart} closeLabel={t.close} onClose={onClose} />
      {dropped > 0 && <p className="bg-amber-100 px-4 py-2 text-sm font-medium text-amber-900">{t.dropped}</p>}
      <ul className="flex shrink-0 flex-col divide-y divide-zinc-200 px-4">
        {cart.lines.map((line) => (
          <li key={line.key} className="flex items-center gap-3 py-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">{line.name}</span>
              {line.detail && <span className="text-sm text-zinc-700">{line.detail}</span>}
              <bdi className="text-sm font-medium whitespace-nowrap text-zinc-700">{money(line.total)}</bdi>
            </div>
            <Stepper quantity={line.quantity} name={line.name} onChange={(quantity) => setQuantity(line.key, quantity)} />
          </li>
        ))}
      </ul>
      <div className="flex shrink-0 flex-col gap-3 px-4 pt-1 pb-3">
        {asking ? (
          <div role="group" aria-label={t.clearQuestion} className="flex flex-wrap items-center gap-2">
            <p className="font-medium">{t.clearQuestion}</p>
            <button type="button" onClick={clear} className="inline-flex min-h-11 items-center rounded-lg border border-red-700 px-3 font-medium text-red-700">
              {t.clearYes}
            </button>
            <button type="button" autoFocus onClick={() => setAsking(false)} className="inline-flex min-h-11 items-center rounded-lg border border-zinc-300 px-3 font-medium">
              {t.back}
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="-ms-2 inline-flex min-h-11 items-center self-start rounded-lg px-2 text-sm font-medium text-red-700 underline underline-offset-4">
            {t.clearCart}
          </button>
        )}
        {why && <p className="rounded-xl bg-zinc-100 px-3 py-2 text-sm leading-relaxed text-zinc-800">{why}</p>}
      </div>
      {/* The total stays in view at the bottom of the sheet while a long cart scrolls above it. */}
      <div className="sticky bottom-0 flex shrink-0 flex-col gap-3 border-t border-zinc-200 bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-lg font-bold">
          <span>{t.total}</span>
          <bdi className="whitespace-nowrap">{money(cart.total)}</bdi>
        </p>
        {canOrder && (
          <button type="button" onClick={() => setStep("details")} className="min-h-12 rounded-xl bg-brand px-4 font-semibold text-on-brand hover:bg-brand-dark">
            {t.orderNow}
          </button>
        )}
      </div>
    </>
  );
}

function OrderForm({ titleId, onClose, onBack }: { titleId: string; onClose: () => void; onBack: () => void }) {
  const { slug, lang, t, money, cart, ordering, branch, sent } = useMenu();
  const router = useRouter();
  const table = ordering?.table?.ordersHere ? ordering.table : null;
  // At a table there is nothing to choose: that is where the customer is sitting. Elsewhere, "table" needs its code.
  const types: OrderType[] = table ? ["table"] : (branch?.types ?? []).filter((type) => type !== "table");
  const [saved] = useState(remembered);
  const [type, setType] = useState<OrderType>(types[0] ?? "pickup");
  const [name, setName] = useState(saved.name ?? "");
  const [car, setCar] = useState(saved.car ?? "");
  const [wait, setWait] = useState(0);
  const [note, setNote] = useState("");
  const [promo, setPromo] = useState<Promo | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // One key per order: pressing send again after a lost answer returns the same order instead of making a second.
  const [key] = useState(() => crypto.randomUUID());
  const discount = Math.min(promo?.discount ?? 0, cart.total);
  const total = cart.total - discount;
  if (!branch) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending || !branch) return;
    if (type === "car" && !car.trim()) {
      setProblem(t.carNeeded);
      return;
    }
    setSending(true);
    setProblem(null);
    try {
      const response = await fetch(`/api/m/${slug}/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key,
          branchId: branch.id,
          type,
          tableCode: table?.code ?? null,
          lines: cart.lines.map(({ itemId, sizeId, addonIds, quantity }) => ({ itemId, sizeId, addonIds, quantity })),
          name,
          car: type === "car" ? car : null,
          note,
          inMinutes: type === "table" ? 0 : wait,
          promo: promo?.code ?? null,
          expectedTotal: total,
          lang,
        }),
      });
      const body = (await response.json()) as { token?: string; number?: string; error?: { code: string; problem?: keyof typeof t.promoProblem } };
      if (response.ok && body.token && body.number) {
        try {
          localStorage.setItem(REMEMBERED, JSON.stringify({ name: name.trim(), car: car.trim() }));
        } catch {
          // Not remembered: only a convenience.
        }
        sent({ token: body.token, number: body.number });
        router.push(`/t/${body.token}`);
        return;
      }
      const code = body.error?.code ?? "invalid";
      if (code === "promo") {
        setPromo(null);
        setProblem(t.promoProblem[body.error?.problem ?? "unknown"]);
      } else {
        setProblem(code in t.orderProblem ? t.orderProblem[code as OrderProblem] : t.orderProblem.invalid);
        // The menu moved on while the customer was choosing: show today's prices and items under the message.
        if (code === "price_changed" || code === "unavailable") {
          setPromo(null);
          router.refresh();
        }
      }
    } catch {
      setProblem(t.networkError);
    }
    setSending(false);
  }

  const field = "min-h-12 w-full rounded-xl border border-zinc-300 bg-surface px-3 text-base text-zinc-900 placeholder:text-zinc-600 focus-visible:border-brand";
  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col">
      <SheetHeader id={titleId} title={t.checkout} closeLabel={t.close} onClose={onClose} onBack={{ label: t.cart, go: onBack }} />
      <div className="flex flex-col gap-5 px-4 py-4">
        {table ? (
          <p className="flex items-center gap-2 text-lg font-bold">
            <TableIcon size={24} className="shrink-0 text-brand" />
            {t.table(table.label)}
            <span className="text-sm font-normal text-zinc-600">{branch.name}</span>
          </p>
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">{t.howReceive}</legend>
            {types.map((option) => {
              const TypeIcon = TYPE_ICON[option];
              return (
                <label key={option} className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-zinc-200 px-3 py-2 transition-colors has-checked:border-brand has-checked:bg-brand/5">
                  <input type="radio" name="type" className="h-5 w-5 accent-brand" checked={type === option} onChange={() => setType(option)} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{t.orderType[option]}</span>
                    <span className="text-sm text-zinc-600">{option === "pickup" ? `${branch.name}${lang === "ar" ? "،" : ","} ${t.orderTypeHint.pickup}` : t.orderTypeHint[option]}</span>
                  </span>
                  <TypeIcon size={24} className="shrink-0 text-zinc-600" />
                </label>
              );
            })}
          </fieldset>
        )}

        {type === "car" && (
          <label className="flex flex-col gap-1.5">
            <span className="font-medium">{t.car}</span>
            <input value={car} onChange={(e) => setCar(e.target.value)} required maxLength={80} placeholder={t.carExample} className={field} />
          </label>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">
            {t.yourName} <span className="text-sm font-normal text-zinc-600">({t.optional})</span>
          </span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" className={field} />
          {type !== "table" && <span className="text-sm text-zinc-600">{t.nameHint}</span>}
        </label>
        {type !== "table" && (
          <label className="flex flex-col gap-1.5">
            <span className="font-medium">{t.when}</span>
            <select value={wait} onChange={(e) => setWait(Number(e.target.value))} className={field}>
              <option value={0}>{t.asap}</option>
              {WAITS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {t.inMinutes(minutes)}
                </option>
              ))}
            </select>
            {wait === 0 && branch.prepMinutes && <span className="text-sm text-zinc-600">{t.usualWait(branch.prepMinutes)}</span>}
          </label>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">
            {t.note} <span className="text-sm font-normal text-zinc-600">({t.optional})</span>
          </span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={2} placeholder={t.notePlaceholder} className={`${field} py-2.5`} />
        </label>
        {ordering?.promos && <PromoField slug={slug} subtotal={cart.total} promo={promo} onChange={setPromo} />}
      </div>

      <div className="sticky bottom-0 flex flex-col gap-2 border-t border-zinc-200 bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {discount > 0 && (
          <dl className="flex flex-col gap-0.5 text-sm">
            <div className="flex justify-between gap-3">
              <dt>{t.subtotal}</dt>
              <dd>
                <bdi>{money(cart.total)}</bdi>
              </dd>
            </div>
            <div className="flex justify-between gap-3 font-medium text-emerald-700 [.menu-dark_&]:text-emerald-400">
              <dt>{t.discount}</dt>
              <dd>
                <bdi dir="ltr">−{money(discount)}</bdi>
              </dd>
            </div>
          </dl>
        )}
        <p className="text-sm text-zinc-700">{type === "table" ? t.payAtTable : t.payAtShop}</p>
        {problem && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700 [.menu-dark_&]:bg-red-950">
            {problem}
          </p>
        )}
        <button disabled={sending || cart.count === 0} className="flex min-h-13 flex-wrap items-center justify-between gap-x-3 rounded-xl bg-brand px-4 py-2 text-lg font-semibold text-on-brand hover:bg-brand-dark disabled:opacity-60">
          <span>{sending ? t.sending : t.send}</span>
          <bdi className="whitespace-nowrap">{money(total)}</bdi>
        </button>
      </div>
    </form>
  );
}

function PromoField({ slug, subtotal, promo, onChange }: { slug: string; subtotal: number; promo: Promo | null; onChange: (promo: Promo | null) => void }) {
  const { t } = useMenu();
  const [code, setCode] = useState("");
  const [state, setState] = useState<"idle" | "checking" | keyof typeof t.promoProblem | "offline">("idle");

  async function apply() {
    const wanted = code.trim().toUpperCase();
    if (!wanted) return;
    setState("checking");
    try {
      const response = await fetch(`/api/m/${slug}/promo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: wanted, subtotal }) });
      const body = (await response.json()) as { discount?: number; error?: { code: string } };
      if (response.ok && typeof body.discount === "number") {
        onChange({ code: wanted, discount: body.discount });
        setState("idle");
        return;
      }
      const problem = body.error?.code ?? "unknown";
      setState(problem in t.promoProblem ? (problem as keyof typeof t.promoProblem) : "unknown");
    } catch {
      setState("offline");
    }
  }

  if (promo) {
    return (
      <p className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-1 font-medium text-emerald-800 [.menu-dark_&]:bg-emerald-950 [.menu-dark_&]:text-emerald-300">
        <span role="status">{t.promoApplied(promo.code)}</span>
        <button type="button" onClick={() => onChange(null)} className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">
          {t.removePromo}
        </button>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="promo" className="font-medium">
        {t.promo} <span className="text-sm font-normal text-zinc-600">({t.optional})</span>
      </label>
      <div className="flex gap-2">
        <input
          id="promo"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setState("idle");
          }}
          onKeyDown={(e) => {
            // Enter in this field applies the code; it must not send the order.
            if (e.key === "Enter") {
              e.preventDefault();
              void apply();
            }
          }}
          maxLength={20}
          dir="ltr"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          className="min-h-12 min-w-0 flex-1 rounded-xl border border-zinc-300 bg-surface px-3 text-center font-medium tracking-wider text-zinc-900 uppercase"
        />
        <button type="button" onClick={apply} disabled={!code.trim() || state === "checking"} className="min-h-12 rounded-xl border border-zinc-300 px-4 font-medium hover:bg-zinc-100 disabled:opacity-50">
          {t.applyPromo}
        </button>
      </div>
      {state !== "idle" && state !== "checking" && (
        <p role="alert" className="text-sm text-red-700">
          {state === "offline" ? t.networkError : t.promoProblem[state]}
        </p>
      )}
    </div>
  );
}
