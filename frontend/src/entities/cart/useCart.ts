"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import type { SaleItem, VerifiedOrder } from "./cart";
import { useMockSession } from "@/entities/session/useMockSession";
import { checkoutCart, itemCount, readApprovalIds, readLines, saveCartAction } from "./cart";
import { withCartLock } from "./guestCart";
import type { CartAction, CartLine, CartReplacement } from "./types";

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
    return undefined;
  }
}

export function useCart() {
  const { session, restoring, cartMerge } = useMockSession();
  const waiting = restoring || cartMerge?.status === "pending";
  const key = `pawfit-cart-v2:${session?.userId ?? "guest"}`;
  const raw = useSyncExternalStore(subscribe, () => snapshot(key), () => undefined);
  const lines = useMemo(() => readLines(raw ?? null), [raw]);
  const approvalIds = useMemo(() => waiting ? null : readApprovalIds(raw), [raw, waiting]);
  const [error, setError] = useState("");

  function commit(action: CartAction | CartReplacement, products: SaleItem[]) {
    try {
      if (waiting || cartMerge?.status === "failed") {
        throw new Error("장바구니 병합을 완료한 후 다시 시도해 주세요.");
      }
      if (action.type === "add" && !action.optionId) {
        throw new Error("상품 상세에서 실제 구매 옵션을 선택해 주세요.");
      }
      saveCartAction(localStorage, key, action, products);
      window.dispatchEvent(new Event(event));
      setError("");
      return true;
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : "장바구니를 저장하지 못했어요. 브라우저 저장 설정을 확인해 주세요.");
      return false;
    }
  }

  function dispatch(action: CartAction, products: SaleItem[] = []) {
    return commit(action, products);
  }

  function replaceSoldOut(action: CartReplacement, products: SaleItem[], active: () => boolean) {
    return withCartLock(() => active() && commit(action, products));
  }

  function completeCheckout<T, P extends SaleItem>(
    expected: CartLine[],
    checked: VerifiedOrder<P>,
    save: (order: VerifiedOrder<P>) => { order: T; rollback: () => void },
  ) {
    const order = checkoutCart(key, expected, checked, save);
    window.dispatchEvent(new Event(event));
    return order;
  }

  return { lines, approvalIds, count: itemCount(lines), dispatch, replaceSoldOut, completeCheckout, error, ready: !waiting && raw !== undefined };
}
