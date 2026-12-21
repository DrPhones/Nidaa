"use client";

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  BASE_SIZE_NAME,
  MAX_LINE_QUANTITY,
  addLine,
  formatHalalas,
  halalas,
  parseCart,
  priceCart,
  setLineQuantity,
  type Catalogue,
  type CartLine,
  type PricedCart,
} from "@/lib/cart";
import { CURRENCY } from "@/lib/price";

// ---- The cart, kept in this browser only ----

const EMPTY: CartLine[] = [];

type CartStore = {
  subscribe: (listener: () => void) => () => void;
  snapshot: () => CartLine[];
  change: (next: (lines: CartLine[]) => CartLine[]) => void;
};

/** One shop's cart in localStorage. If the browser refuses storage, the cart still works until the page is closed. */
function createStore(slug: string): CartStore {
  const key = `cart:${slug}`;
  const listeners = new Set<() => void>();
  let lines: CartLine[] | null = null;
  const load = (): CartLine[] => {
    try {
      return parseCart(JSON.parse(window.localStorage.getItem(key) ?? "[]"));
    } catch {
      return EMPTY;
    }
  };
  const notify = () => {
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener) {
      // Another tab of the same menu changed the cart.
      const onStorage = (event: StorageEvent) => {
        if (event.key !== key) return;
        lines = load();
        notify();
      };
      listeners.add(listener);
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
    snapshot() {
      lines ??= load();
      return lines;
    },
    change(next) {
      lines = next(lines ?? load());
      try {
        window.localStorage.setItem(key, JSON.stringify(lines));
      } catch {
        // Private mode or a full disk: keep the cart in memory.
      }
      notify();
    },
  };
}

const subscribeNever = () => () => {};
/** False on the server and while the page hydrates, true after: cart controls only show once they can work. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
}

type CartContext = {
  catalogue: Catalogue;
  cart: PricedCart;
  add: (line: CartLine) => void;
  setQuantity: (key: string, quantity: number) => void;
  choose: (itemId: string) => void;
};

const Context = createContext<CartContext | null>(null);

function useCart(): CartContext {
  const value = useContext(Context);
  if (!value) throw new Error("Cart controls must be inside CartProvider");
  return value;
}

const money = (amount: number) => `${formatHalalas(amount)} ${CURRENCY}`;

// ---- Small parts ----

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function MinusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <path d="M5 12h14" />
    </svg>
  );
}

const roundButton = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-40";
const plusStyle = `${roundButton} bg-brand text-on-brand hover:bg-brand-dark`;
const minusStyle = `${roundButton} border border-zinc-300 bg-surface text-zinc-900 hover:bg-zinc-100`;

/**
 * "− 2 +". At zero only the "+" shows. The plus button is always the same
 * element, in the same place, so keyboard focus stays on it while the count
 * changes; when the minus button goes away, focus moves to the plus.
 */
function Stepper({ quantity, name, onChange, min = 0 }: { quantity: number; name: string; onChange: (quantity: number) => void; min?: number }) {
  const plus = useRef<HTMLButtonElement>(null);
  const counted = quantity > 0;
  return (
    <div className="flex items-center gap-1">
      {counted && (
        <button
          type="button"
          className={minusStyle}
          disabled={quantity <= min}
          aria-label={`أنقص ${name}`}
          onClick={() => {
            if (quantity - 1 <= 0) plus.current?.focus();
            onChange(quantity - 1);
          }}
        >
          <MinusIcon />
        </button>
      )}
      {counted && (
        <span className="min-w-7 text-center font-semibold text-zinc-900 tabular-nums" aria-label={`الكمية ${quantity}`}>
          {quantity}
        </span>
      )}
      <button
        ref={plus}
        type="button"
        className={plusStyle}
        disabled={quantity >= MAX_LINE_QUANTITY}
        aria-label={counted ? `زد ${name}` : `أضف ${name} إلى السلة`}
        onClick={() => onChange(quantity + 1)}
      >
        <PlusIcon />
      </button>
    </div>
  );
}

/** A modal sheet: from the bottom on a phone, centred on a wide screen. Escape and a press outside close it. */
function Sheet({ open, onClose, labelledBy, children }: { open: boolean; onClose: () => void; labelledBy: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-lg overflow-hidden rounded-t-3xl bg-surface p-0 text-zinc-900 shadow-2xl backdrop:bg-black/50 sm:my-auto sm:rounded-3xl"
    >
      {/*
        The sheet scrolls as one piece. A list with its own small scroll window under a fixed footer was squeezed to
        one row on a phone held sideways, and to nothing at very large text.
      */}
      {open && <div className="flex max-h-[85dvh] flex-col overflow-y-auto overscroll-contain">{children}</div>}
    </dialog>
  );
}

function SheetHeader({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  return (
    <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-zinc-200 bg-surface px-4 py-2">
      <h2 id={id} className="text-lg font-bold">
        {title}
      </h2>
      <button type="button" onClick={onClose} className="inline-flex min-h-11 items-center rounded-lg px-3 font-medium text-zinc-700 hover:bg-zinc-100">
        إغلاق
      </button>
    </div>
  );
}

// ---- Choosing a size and add-ons ----

function Chooser({ itemId, titleId, onDone }: { itemId: string; titleId: string; onDone: () => void }) {
  const { catalogue, add } = useCart();
  const item = catalogue[itemId];
  const [sizeId, setSizeId] = useState<string | null>(null);
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  if (!item) return null;

  const size = item.sizes.find((option) => option.id === sizeId);
  // The item's own price first, then the sizes from the cheapest: the order a customer compares them in.
  const sizes = [...item.sizes].sort((a, b) => halalas(a.price) - halalas(b.price));
  const unit = halalas(size ? size.price : item.price) + item.addons.filter((o) => addonIds.includes(o.id)).reduce((sum, o) => sum + halalas(o.price), 0);
  // The price folds under the name when the two do not fit on one line (very large text).
  const choice = "flex min-h-12 cursor-pointer flex-wrap items-center gap-x-3 rounded-xl border border-zinc-200 px-3 py-1 has-checked:border-brand has-checked:bg-brand/5";

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        add({ itemId, sizeId, addonIds, quantity });
        onDone();
      }}
    >
      <SheetHeader id={titleId} title={item.name} onClose={onDone} />
      <div className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-4">
        {item.sizes.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">الحجم</legend>
            {[{ id: null, name: BASE_SIZE_NAME, price: item.price }, ...sizes].map((option) => (
              <label key={option.id ?? "base"} className={choice}>
                <input type="radio" name="size" className="h-5 w-5 accent-brand" checked={sizeId === option.id} onChange={() => setSizeId(option.id)} />
                <span className="flex-1">{option.name}</span>
                <bdi className="font-semibold whitespace-nowrap">{money(halalas(option.price))}</bdi>
              </label>
            ))}
          </fieldset>
        )}
        {item.addons.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">إضافات (اختياري)</legend>
            {item.addons.map((option) => (
              <label key={option.id} className={choice}>
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-brand"
                  checked={addonIds.includes(option.id)}
                  onChange={(event) => setAddonIds((ids) => (event.target.checked ? [...ids, option.id] : ids.filter((id) => id !== option.id)))}
                />
                <span className="flex-1">{option.name}</span>
                <bdi className="whitespace-nowrap text-zinc-700">
                  <bdi dir="ltr">+{formatHalalas(halalas(option.price))}</bdi> {CURRENCY}
                </bdi>
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-zinc-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Stepper quantity={quantity} name={item.name} min={1} onChange={setQuantity} />
        <button className="flex min-h-12 flex-1 flex-col rounded-lg bg-brand px-4 py-2.5 font-semibold text-on-brand hover:bg-brand-dark items-center justify-center gap-x-3 leading-tight sm:flex-row sm:justify-between">
          <span className="whitespace-nowrap">أضف إلى السلة</span>
          <bdi className="whitespace-nowrap">{money(unit * quantity)}</bdi>
        </button>
      </div>
    </form>
  );
}

// ---- The cart itself ----

function CartSheet({ titleId, onClose, onClear }: { titleId: string; onClose: () => void; onClear: () => void }) {
  const { cart, setQuantity } = useCart();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <SheetHeader id={titleId} title="السلة" onClose={onClose} />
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
      {/* The total stays in view at the bottom of the sheet while a long cart scrolls above it. */}
      <p className="sticky bottom-0 flex shrink-0 flex-wrap items-baseline justify-between gap-x-3 border-t border-zinc-200 bg-surface px-4 py-3 text-lg font-bold">
        <span>الإجمالي</span>
        <bdi className="whitespace-nowrap">{money(cart.total)}</bdi>
      </p>
      <div className="flex shrink-0 flex-col gap-3 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <p className="rounded-xl bg-zinc-100 px-3 py-2 text-sm leading-relaxed text-zinc-800">
          السلة ليست طلباً: اعرضها على الكاشير ليسجّل طلبك. الطلب والدفع عند الكاشير، والسعر النهائي هو ما يظهر في الفاتورة.
        </p>
        {asking ? (
          <div role="group" aria-label="إفراغ السلة؟" className="flex flex-wrap items-center gap-2">
            <p className="font-medium">إفراغ السلة؟</p>
            <button type="button" onClick={onClear} className="inline-flex min-h-11 items-center rounded-lg border border-red-700 px-3 font-medium text-red-700">
              نعم، أفرغها
            </button>
            <button type="button" autoFocus onClick={() => setAsking(false)} className="inline-flex min-h-11 items-center rounded-lg border border-zinc-300 px-3 font-medium">
              تراجع
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="inline-flex min-h-11 items-center self-start rounded-lg px-2 font-medium text-red-700 underline underline-offset-4">
            إفراغ السلة
          </button>
        )}
      </div>
    </>
  );
}

/**
 * Holds the cart for one shop's menu page and shows its bar and sheets. The
 * menu itself stays server rendered: it is passed in as children.
 */
export function CartProvider({ slug, catalogue, children }: { slug: string; catalogue: Catalogue; children: ReactNode }) {
  const [store] = useState(() => createStore(slug));
  const lines = useSyncExternalStore(store.subscribe, store.snapshot, () => EMPTY);
  const cart = useMemo(() => priceCart(lines, catalogue), [lines, catalogue]);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  const chooserTitle = useId();
  const cartTitle = useId();

  const value = useMemo<CartContext>(
    () => ({
      catalogue,
      cart,
      add(line) {
        store.change((current) => addLine(current, line));
        setSaid(`أُضيف ${catalogue[line.itemId]?.name ?? "الصنف"} إلى السلة`);
      },
      setQuantity(key, quantity) {
        store.change((current) => setLineQuantity(current, key, quantity));
      },
      choose: setChoosing,
    }),
    [catalogue, cart, store],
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
          <div className="fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mx-auto flex min-h-14 w-full max-w-lg flex-wrap items-center justify-between gap-x-3 rounded-2xl bg-brand px-5 py-1.5 font-semibold text-on-brand shadow-xl hover:bg-brand-dark"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-on-brand px-2 text-sm font-bold text-brand tabular-nums">{cart.count}</span>
                <span className="flex min-w-0 flex-col items-start text-start leading-tight">
                  <span className="whitespace-nowrap">عرض السلة</span>
                  <span className="text-xs font-normal">اعرضها على الكاشير</span>
                </span>
              </span>
              <bdi className="whitespace-nowrap">{money(cart.total)}</bdi>
            </button>
          </div>
        </>
      )}
      <Sheet open={choosing !== null} onClose={() => setChoosing(null)} labelledBy={chooserTitle}>
        {choosing !== null && <Chooser key={choosing} itemId={choosing} titleId={chooserTitle} onDone={() => setChoosing(null)} />}
      </Sheet>
      <Sheet open={showCart} onClose={() => setOpen(false)} labelledBy={cartTitle}>
        <CartSheet
          titleId={cartTitle}
          onClose={() => setOpen(false)}
          onClear={() => {
            store.change(() => EMPTY);
            setOpen(false);
            setSaid("أُفرغت السلة");
          }}
        />
      </Sheet>
    </Context.Provider>
  );
}

/** The "+" beside an item. An item with sizes or add-ons asks which first; a plain item is added at once. */
export function AddToCart({ itemId, name }: { itemId: string; name: string }) {
  const { catalogue, cart, add, setQuantity, choose } = useCart();
  const hydrated = useHydrated();
  const item = catalogue[itemId];
  // Reserve the button's place so the card does not jump when the page becomes interactive.
  if (!hydrated || !item) return <span aria-hidden="true" className="h-11 w-11 shrink-0" />;

  const mine = cart.lines.filter((line) => line.itemId === itemId);
  const quantity = mine.reduce((sum, line) => sum + line.quantity, 0);
  if (item.sizes.length > 0 || item.addons.length > 0) {
    return (
      <button type="button" className={`${plusStyle} relative`} aria-label={quantity > 0 ? `أضف ${name} إلى السلة، في السلة ${quantity}` : `أضف ${name} إلى السلة`} onClick={() => choose(itemId)}>
        <PlusIcon />
        {quantity > 0 && (
          <span aria-hidden="true" className="absolute -top-1.5 -start-1.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-zinc-900 px-1.5 text-xs font-bold text-surface tabular-nums">
            {quantity}
          </span>
        )}
      </button>
    );
  }
  return (
    <Stepper
      quantity={quantity}
      name={name}
      onChange={(next) => (quantity === 0 ? add({ itemId, sizeId: null, addonIds: [], quantity: 1 }) : setQuantity(mine[0].key, next))}
    />
  );
}
