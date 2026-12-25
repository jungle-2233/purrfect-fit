"use client";

import { useState, type FormEvent } from "react";
import { validateCheckout } from "../checkout";
import type { Checkout } from "@/entities/order/storage";
import type { CartLine } from "@/entities/cart/types";
import { useCart } from "@/entities/cart/useCart";
import { summarize, selectedLines } from "@/entities/cart/cart";
import { orderKey, readOrders, saveReceipt, submitOrder, type Receipt } from "@/entities/order/storage";
import { products } from "@/entities/product/shopProducts";
import { useMockSession } from "@/entities/session/useMockSession";

export function useOrder(direct?: CartLine[]) {
  const { session } = useMockSession();
  const { lines, ready, completeCheckout } = useCart();
  const summary = summarize(direct ?? selectedLines(lines), products);
  const invalid = direct && summary.rows.length !== direct.length;
  const quote = invalid ? summarize([], products) : summary;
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

  function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (receipt || !ready || !quote.rows.length) return;
    const form = event.currentTarget;
    const result = validateCheckout(new FormData(form));
    if ("message" in result) {
      const field = form.elements.namedItem(result.field);
      if (field instanceof HTMLInputElement) {
        field.setCustomValidity(result.message);
        field.reportValidity();
      }
      return;
    }
    const checkout: Checkout = result;
    try {
      function save(current: typeof quote) {
        const next: Receipt = {
          checkout,
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          items: current.rows.map(({ line, product, amount }) => ({
            ...line, name: product.name, unitPrice: amount / line.quantity,
            imageUrl: product.imageUrl, imageFit: product.imageFit,
          })),
          subtotal: current.subtotal, shipping: current.shipping, total: current.total,
        };
        return saveReceipt(key, next);
      }
      const order = submitOrder(
        direct,
        () => save(quote),
        () => completeCheckout(lines, () => save(quote)),
      );
      setReceipt(order);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : "테스트 주문을 저장하지 못했어요. 다시 시도해 주세요.");
    }
  }

  return { quote, ready, receipt, history, error: invalid ? "주문할 상품의 가격과 옵션을 다시 확인해 주세요." : error, placeOrder, showHistory, key };
}
