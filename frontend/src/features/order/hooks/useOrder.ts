"use client";

import { useState } from "react";
import type { CartLine } from "@/entities/cart/types";
import { useCart } from "@/entities/cart/useCart";
import { summarize, readLines } from "@/entities/cart/cart";
import { orderKey, readOrders, type Receipt } from "@/entities/order/storage";
import { products } from "@/entities/product/shopProducts";
import { useMockSession } from "@/entities/session/useMockSession";

export function useOrder(direct?: CartLine) {
  const { session } = useMockSession();
  const { lines, ready, completeCheckout } = useCart();
  const quote = summarize(direct ? [direct] : lines, products);
  const [receipt, setReceipt] = useState<Receipt>();
  const [history, setHistory] = useState<Receipt[]>();
  const [error, setError] = useState("");
  const key = orderKey(session?.userId);

  function showHistory() {
    try {
      setHistory(readOrders(key));
      setError("");
    } catch {
      setError("구매 기록을 불러오지 못했어요.");
    }
  }

  function placeOrder() {
    if (receipt || !ready || !quote.rows.length) return;
    try {
      function save(current: typeof quote) {
        const next: Receipt = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          items: current.rows.map(({ line, product, amount }) => ({
            ...line, name: product.name, unitPrice: amount / line.quantity,
            imageUrl: product.imageUrl, imageFit: product.imageFit,
          })),
          subtotal: current.subtotal, shipping: current.shipping, total: current.total,
        };
        const previous = localStorage.getItem(key);
        localStorage.setItem(key, JSON.stringify([next, ...readOrders(key)]));
        return { order: next, rollback: () => {
          if (previous === null) localStorage.removeItem(key);
          else localStorage.setItem(key, previous);
        } };
      }
      const order = direct
        ? save(quote).order
        : completeCheckout(lines, raw => save(summarize(readLines(raw, products), products)));
      setReceipt(order);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : "테스트 주문을 저장하지 못했어요. 다시 시도해 주세요.");
    }
  }

  return { quote, ready, receipt, history, error, placeOrder, showHistory };
}
