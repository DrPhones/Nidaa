"use client";

import { useSyncExternalStore } from "react";
import { parseCart, type CartLine } from "@/lib/cart";

/** What the menu page keeps in this browser: the cart, and the orders sent from here lately. */

export const EMPTY: CartLine[] = [];

type Store<T> = { subscribe: (listener: () => void) => () => void; snapshot: () => T; change: (next: (value: T) => T) => void };

/** One value in localStorage, shared between tabs. If the browser refuses storage, it lives until the page is closed. */
function createStore<T>(key: string, read: (raw: unknown) => T, empty: T): Store<T> {
  const listeners = new Set<() => void>();
  let value: T | undefined;
  const load = (): T => {
    try {
      return read(JSON.parse(window.localStorage.getItem(key) ?? "null"));
    } catch {
      return empty;
    }
  };
  const notify = () => {
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener) {
      const onStorage = (event: StorageEvent) => {
        if (event.key !== key) return;
        value = load();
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
      value ??= load();
      return value;
    },
    change(next) {
      value = next(value ?? load());
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Private mode or a full disk: keep it in memory.
      }
      notify();
    },
  };
}

export const createCartStore = (slug: string) => createStore<CartLine[]>(`cart:${slug}`, parseCart, EMPTY);

export type SentOrder = { token: string; number: string; at: number };
export const NO_ORDERS: SentOrder[] = [];
/** An order is offered as "my order" for this long. */
const ORDER_MEMORY_MS = 6 * 3_600_000;

function parseOrders(raw: unknown): SentOrder[] {
  if (!Array.isArray(raw)) return NO_ORDERS;
  const kept = raw.filter(
    (o): o is SentOrder =>
      typeof o === "object" && o !== null && /^[A-Za-z0-9_-]{22}$/.test(String((o as SentOrder).token)) && typeof (o as SentOrder).number === "string" && Date.now() - Number((o as SentOrder).at) < ORDER_MEMORY_MS,
  );
  return kept.length > 0 ? kept.slice(0, 5) : NO_ORDERS;
}

export const createOrdersStore = (slug: string) => createStore<SentOrder[]>(`orders:${slug}`, parseOrders, NO_ORDERS);

const never = () => () => {};
/** False on the server and while the page hydrates, true after: controls only show once they can work. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}
