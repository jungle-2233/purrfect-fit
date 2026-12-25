"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { products } from "@/entities/product/shopProducts";
import { useMockSession } from "@/entities/session/useMockSession";
import { itemCount, readLines, remainingLines, selectedLines, updateCart } from "./cart";
import type { CartAction, CartLine } from "./types";

const event = "pawfit-cart-change";

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(event, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(event, notify);
  };
}

function snapshot(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function useCart() {
  const { session } = useMockSession();
  const key = `pawfit-cart-v1:${session?.userId ?? "guest"}`;
  const raw = useSyncExternalStore(subscribe, () => snapshot(key), () => undefined);
  const lines = useMemo(() => readLines(raw ?? null, products), [raw]);
  const [error, setError] = useState("");

  function dispatch(action: CartAction) {
    try {
      const current = readLines(localStorage.getItem(key), products);
      const next = updateCart(current, action, products);
      localStorage.setItem(key, JSON.stringify(next));
      window.dispatchEvent(new Event(event));
      setError("");
      return true;
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : "장바구니를 저장하지 못했어요. 브라우저 저장 설정을 확인해 주세요.");
      return false;
    }
  }

  function completeCheckout<T>(
    expected: CartLine[],
    save: () => { order: T; rollback: () => void },
  ) {
    const current = localStorage.getItem(key);
    const remaining = remainingLines(readLines(current, products), expected);
    if (!selectedLines(expected).length) throw new Error("주문할 상품을 선택해 주세요.");
    const { order, rollback } = save();
    try {
      if (remaining.length) localStorage.setItem(key, JSON.stringify(remaining));
      else localStorage.removeItem(key);
    } catch (cause) {
      rollback();
      throw cause;
    }
    window.dispatchEvent(new Event(event));
    return order;
  }

  return { lines, count: itemCount(lines), dispatch, completeCheckout, error, ready: raw !== undefined };
}
