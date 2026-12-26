"use client";

import { createContext, useContext, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { MinusIcon, PlusIcon } from "@/components/icons";
import { MAX_LINE_QUANTITY, addLine, formatHalalas, halalas, hasChoices, pickedIn, priceCart, setLineQuantity, unansweredGroup, type Catalogue, type CartLine, type PricedCart } from "@/lib/cart";
import { CUSTOMER_TEXT, type CustomerText } from "@/lib/customer-text";
import { currency, type Lang } from "@/lib/i18n";
import type { Ordering, OrderingBranch } from "@/server/orders";
import { CartSheet } from "./checkout";
import { Sheet, SheetHeader } from "./sheet";
import { EMPTY, NO_ORDERS, createCartStore, createOrdersStore, useHydrated, type SentOrder } from "./store";

/** What the item's sheet shows beyond the cart's own knowledge of it. */
export type ItemDetails = Record<string, { description: string | null; photo: string | null; notes: string[]; soldOut: boolean; price: string; name: string }>;

type MenuContext = {
  slug: string;
  lang: Lang;
  t: CustomerText;
  money: (amount: number) => string;
  catalogue: Catalogue;
  cart: PricedCart;
  /** Lines saved earlier that today's menu no longer offers. */
  dropped: number;
  ordering: Ordering | null;
  /** The branch this visit is for: the table's, the chosen one, or the only one. */
  branch: OrderingBranch | null;
  orders: SentOrder[];
  add: (line: CartLine) => void;
  setQuantity: (key: string, quantity: number) => void;
  clear: () => void;
  choose: (itemId: string) => void;
  sent: (order: { token: string; number: string }) => void;
};

const Context = createContext<MenuContext | null>(null);

export function useMenu(): MenuContext {
  const value = useContext(Context);
  if (!value) throw new Error("Menu controls must be inside CartProvider");
  return value;
}

const roundButton = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-[background-color,transform] duration-150 active:scale-95 disabled:opacity-40";
const plusStyle = `${roundButton} bg-brand text-on-brand hover:bg-brand-dark`;
const minusStyle = `${roundButton} border border-zinc-300 bg-surface text-zinc-900 hover:bg-zinc-100`;

/**
 * "− 2 +". At zero only the "+" shows. The plus button is always the same
 * element, in the same place, so keyboard focus stays on it while the count
 * changes; when the minus button goes away, focus moves to the plus.
 */
export function Stepper({ quantity, name, onChange, min = 0 }: { quantity: number; name: string; onChange: (quantity: number) => void; min?: number }) {
  const { t } = useMenu();
  const plus = useRef<HTMLButtonElement>(null);
  const counted = quantity > 0;
  return (
    <div className="flex items-center gap-1">
      {counted && (
        <button
          type="button"
          className={minusStyle}
          disabled={quantity <= min}
          aria-label={t.less(name)}
          onClick={() => {
            if (quantity - 1 <= 0) plus.current?.focus();
            onChange(quantity - 1);
          }}
        >
          <MinusIcon />
        </button>
      )}
      {counted && (
        <span className="min-w-7 text-center font-semibold text-zinc-900 tabular-nums" aria-label={t.quantity(quantity)}>
          {quantity}
        </span>
      )}
      <button ref={plus} type="button" className={plusStyle} disabled={quantity >= MAX_LINE_QUANTITY} aria-label={counted ? t.more(name) : t.addItem(name)} onClick={() => onChange(quantity + 1)}>
        <PlusIcon />
      </button>
    </div>
  );
}

// ---- One item: photo, description, size, choices ----

function ItemSheet({ itemId, details, titleId, onDone }: { itemId: string; details: ItemDetails; titleId: string; onDone: () => void }) {
  const { catalogue, add, t, money, lang } = useMenu();
  const item = Object.hasOwn(catalogue, itemId) ? catalogue[itemId] : undefined;
  const shown = details[itemId];
  const [sizeId, setSizeId] = useState<string | null>(null);
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [problem, setProblem] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  if (!shown) return null;

  const size = item?.sizes.find((option) => option.id === sizeId);
  // The item's own price first, then the sizes from the cheapest: the order a customer compares them in.
  const sizes = item ? [...item.sizes].sort((a, b) => halalas(a.price) - halalas(b.price)) : [];
  const extras = item ? [...item.groups.flatMap((group) => group.choices), ...item.addons] : [];
  const unit = halalas(size ? size.price : shown.price) + extras.filter((o) => extraIds.includes(o.id)).reduce((sum, o) => sum + halalas(o.price), 0);
  // The price folds under the name when the two do not fit on one line (very large text).
  const choice =
    "flex min-h-12 cursor-pointer flex-wrap items-center gap-x-3 rounded-xl border border-zinc-200 px-3 py-1 transition-colors has-checked:border-brand has-checked:bg-brand/5 has-disabled:cursor-not-allowed has-disabled:opacity-50";
  const plus = (price: string) =>
    halalas(price) === 0 ? null : (
      <bdi className="whitespace-nowrap text-zinc-700">
        <bdi dir="ltr">+{formatHalalas(halalas(price))}</bdi> {currency(lang)}
      </bdi>
    );

  return (
    <form
      ref={form}
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (!item) return;
        const open = unansweredGroup(item, extraIds);
        if (open) {
          setProblem(open.id);
          form.current?.querySelector<HTMLElement>(`[data-group="${open.id}"] input`)?.focus();
          return;
        }
        add({ itemId, sizeId, addonIds: extraIds, quantity });
        onDone();
      }}
    >
      <SheetHeader id={titleId} title={shown.name} closeLabel={t.close} onClose={onDone} />
      {shown.photo && (
        // eslint-disable-next-line @next/next/no-img-element -- the shop's own small photo, already resized on upload
        <img src={shown.photo} alt={t.photoOf(shown.name)} width={720} height={540} className="aspect-16/10 w-full bg-zinc-100 object-cover" />
      )}
      <div className="flex flex-col gap-5 px-4 py-4">
        {(shown.description || shown.notes.length > 0) && (
          <div className="flex flex-col gap-1.5">
            {shown.description && <p className="leading-relaxed text-pretty text-zinc-700">{shown.description}</p>}
            {shown.notes.length > 0 && <p className="text-sm text-zinc-600">{shown.notes.join(" · ")}</p>}
          </div>
        )}
        {item && item.sizes.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">{t.size}</legend>
            {[{ id: null, name: t.baseSize, price: item.price }, ...sizes].map((option) => (
              <label key={option.id ?? "base"} className={choice}>
                <input type="radio" name="size" className="h-5 w-5 accent-brand" checked={sizeId === option.id} onChange={() => setSizeId(option.id)} />
                <span className="flex-1">{option.name}</span>
                <bdi className="font-semibold whitespace-nowrap">{money(halalas(option.price))}</bdi>
              </label>
            ))}
          </fieldset>
        )}
        {item?.groups
          .filter((group) => group.choices.length > 0)
          .map((group) => {
            const single = group.max === 1;
            const full = !single && pickedIn(group, extraIds) >= group.max;
            const missing = problem === group.id;
            const own = group.choices.map((c) => c.id);
            return (
              <fieldset key={group.id} data-group={group.id} className="flex flex-col gap-2" aria-describedby={missing ? `${titleId}-${group.id}` : undefined}>
                <legend className="mb-2 flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{group.name}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${group.required ? "bg-zinc-900 text-surface" : "bg-zinc-100 text-zinc-700"}`}>
                    {group.required ? t.required : t.optional}
                    {!single && ` · ${t.upTo(group.max)}`}
                  </span>
                </legend>
                {missing && (
                  <p id={`${titleId}-${group.id}`} role="alert" className="text-sm font-medium text-red-700">
                    {t.chooseFirst(group.name)}
                  </p>
                )}
                {group.choices.map((option) => {
                  const checked = extraIds.includes(option.id);
                  return (
                    <label key={option.id} className={choice}>
                      <input
                        type={single && group.required ? "radio" : "checkbox"}
                        name={`g-${group.id}`}
                        className="h-5 w-5 accent-brand"
                        checked={checked}
                        disabled={full && !checked}
                        onChange={(event) => {
                          const on = event.target.checked;
                          setProblem(null);
                          // One answer only: picking another replaces it.
                          setExtraIds((ids) => (on ? [...(single ? ids.filter((id) => !own.includes(id)) : ids), option.id] : ids.filter((id) => id !== option.id)));
                        }}
                      />
                      <span className="flex-1">{option.name}</span>
                      {plus(option.price)}
                    </label>
                  );
                })}
              </fieldset>
            );
          })}
        {item && item.addons.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 flex w-full flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{t.addons}</span>
              <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700">{t.optional}</span>
            </legend>
            {item.addons.map((option) => (
              <label key={option.id} className={choice}>
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-brand"
                  checked={extraIds.includes(option.id)}
                  onChange={(event) => {
                    const on = event.target.checked;
                    setExtraIds((ids) => (on ? [...ids, option.id] : ids.filter((id) => id !== option.id)));
                  }}
                />
                <span className="flex-1">{option.name}</span>
                {plus(option.price)}
              </label>
            ))}
          </fieldset>
        )}
      </div>
      {item ? (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-zinc-200 bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Stepper quantity={quantity} name={shown.name} min={1} onChange={setQuantity} />
          <button className="flex min-h-12 flex-1 flex-col items-center justify-center gap-x-3 rounded-xl bg-brand px-4 py-2.5 leading-tight font-semibold text-on-brand hover:bg-brand-dark sm:flex-row sm:justify-between">
            <span className="whitespace-nowrap">{t.add}</span>
            <bdi className="whitespace-nowrap">{money(unit * quantity)}</bdi>
          </button>
        </div>
      ) : (
        <p className="border-t border-zinc-200 px-4 py-4 text-center font-medium text-zinc-700">{t.soldOut}</p>
      )}
    </form>
  );
}

/**
 * Holds the cart for one shop's menu page and shows its bar and sheets. The
 * menu itself stays server rendered: it is passed in as children.
 */
export function CartProvider({
  slug,
  lang,
  catalogue,
  details,
  ordering,
  branchId,
  children,
}: {
  slug: string;
  lang: Lang;
  catalogue: Catalogue;
  details: ItemDetails;
  ordering: Ordering | null;
  branchId: string | null;
  children: ReactNode;
}) {
  const t = CUSTOMER_TEXT[lang];
  const [store] = useState(() => createCartStore(slug));
  const [ordersStore] = useState(() => createOrdersStore(slug));
  const lines = useSyncExternalStore(store.subscribe, store.snapshot, () => EMPTY);
  const orders = useSyncExternalStore(ordersStore.subscribe, ordersStore.snapshot, () => NO_ORDERS);
  const cart = useMemo(() => priceCart(lines, catalogue, t.baseSize), [lines, catalogue, t]);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  const chooserTitle = useId();
  const cartTitle = useId();
  const branch = ordering?.branches.find((b) => b.id === branchId) ?? null;
  const canOrder = branch !== null && !branch.paused && branch.state.open;

  const value = useMemo<MenuContext>(
    () => ({
      slug,
      lang,
      t,
      money: (amount) => `${formatHalalas(amount)} ${currency(lang)}`,
      catalogue,
      cart,
      dropped: lines.length - cart.lines.length,
      ordering,
      branch,
      orders,
      add(line) {
        store.change((current) => addLine(current, line));
        setSaid(t.added(catalogue[line.itemId]?.name ?? ""));
      },
      setQuantity(key, quantity) {
        store.change((current) => setLineQuantity(current, key, quantity));
      },
      clear() {
        store.change(() => EMPTY);
        setOpen(false);
        setSaid(t.cleared);
      },
      choose: setChoosing,
      sent(order) {
        store.change(() => EMPTY);
        ordersStore.change((current) => [{ ...order, at: Date.now() }, ...current.filter((o) => o.token !== order.token)].slice(0, 5));
      },
    }),
    [slug, lang, t, catalogue, cart, lines.length, ordering, branch, orders, store, ordersStore],
  );
  // The last line was removed while the cart was open: there is nothing left to show.
  const showCart = open && cart.count > 0;

  return (
    <Context.Provider value={value}>
      {children}
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
      {cart.count > 0 && (
        <>
          {/* Keeps the end of the page clear of the bar. */}
          <div aria-hidden="true" className="h-24" />
          <div className="cart-bar fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mx-auto flex min-h-14 w-full max-w-lg flex-wrap items-center justify-between gap-x-3 rounded-2xl bg-brand px-5 py-1.5 font-semibold text-on-brand shadow-xl hover:bg-brand-dark"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-on-brand px-2 text-sm font-bold text-brand tabular-nums">{cart.count}</span>
                <span className="flex min-w-0 flex-col items-start text-start leading-tight">
                  <span className="whitespace-nowrap">{t.viewCart}</span>
                  <span className="text-xs font-normal">{canOrder ? t.orderNow : t.showCashier}</span>
                </span>
              </span>
              <bdi className="whitespace-nowrap">{value.money(cart.total)}</bdi>
            </button>
          </div>
        </>
      )}
      <Sheet open={choosing !== null} onClose={() => setChoosing(null)} labelledBy={chooserTitle}>
        {choosing !== null && <ItemSheet key={choosing} itemId={choosing} details={details} titleId={chooserTitle} onDone={() => setChoosing(null)} />}
      </Sheet>
      <Sheet open={showCart} onClose={() => setOpen(false)} labelledBy={cartTitle}>
        <CartSheet titleId={cartTitle} onClose={() => setOpen(false)} />
      </Sheet>
    </Context.Provider>
  );
}

/** The item's photo, name and price open its sheet. Its own words are the button's name; plain content until the page is ready. */
export function ItemOpener({ itemId, className, children }: { itemId: string; className?: string; children: ReactNode }) {
  const { choose } = useMenu();
  const hydrated = useHydrated();
  if (!hydrated) return <div className={className}>{children}</div>;
  return (
    <button type="button" onClick={() => choose(itemId)} className={`${className ?? ""} text-start`}>
      {children}
    </button>
  );
}

/** The "+" beside an item. An item with questions asks them first; a plain item is added at once. */
export function AddToCart({ itemId, name }: { itemId: string; name: string }) {
  const { catalogue, cart, add, setQuantity, choose, t } = useMenu();
  const hydrated = useHydrated();
  const item = catalogue[itemId];
  // Reserve the button's place so the card does not jump when the page becomes interactive.
  if (!hydrated || !item) return <span aria-hidden="true" className="h-11 w-11 shrink-0" />;

  const mine = cart.lines.filter((line) => line.itemId === itemId);
  const quantity = mine.reduce((sum, line) => sum + line.quantity, 0);
  if (hasChoices(item)) {
    return (
      <button type="button" className={`${plusStyle} relative`} aria-label={quantity > 0 ? t.addItemMore(name, quantity) : t.addItem(name)} onClick={() => choose(itemId)}>
        <PlusIcon />
        {quantity > 0 && (
          <span aria-hidden="true" className="absolute -top-1.5 -start-1.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-zinc-900 px-1.5 text-xs font-bold text-surface tabular-nums">
            {quantity}
          </span>
        )}
      </button>
    );
  }
  return <Stepper quantity={quantity} name={name} onChange={(next) => (quantity === 0 ? add({ itemId, sizeId: null, addonIds: [], quantity: 1 }) : setQuantity(mine[0].key, next))} />;
}
