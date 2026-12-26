"use client";

import { useState, type FormEvent } from "react";
import { validateCheckout } from "../checkout";
import type { Checkout } from "@/entities/order/storage";
import type { CartLine } from "@/entities/cart/types";
import { useCart } from "@/entities/cart/useCart";
import { summarize, selectedLines } from "@/entities/cart/cart";
import { orderKey, readOrders, saveReceipt, submitOrder, type Receipt } from "@/entities/order/storage";
import { useProducts, fetchProducts } from "@/entities/product/useProducts";
import { useMockSession } from "@/entities/session/useMockSession";

export function useOrder(direct?: CartLine[]) {
  const { session } = useMockSession();
  const { lines, ready: cartReady, completeCheckout } = useCart();
  const requested = direct ?? selectedLines(lines);
  const ids = requested.map(line => line.productId);
  const result = useProducts(ids);
  const ready = cartReady && result.ready;
  const { products } = result;
  const summary = summarize(requested, products);
  const invalid = ready && summary.rows.length !== requested.length;
  const [submitting, setSubmitting] = useState(false);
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

  async function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || receipt || !ready || !quote.rows.length) return;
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
    setSubmitting(true);
    try {
      const checked = summarize(requested, await fetchProducts(ids));
      if (checked.rows.length !== requested.length || checked.rows.some(({ amount, line }, i) =>
        amount !== quote.rows[i].amount || line.option !== quote.rows[i].line.option)) {
        throw new Error("옵션, 재고 또는 가격이 변경됐어요. 새로고침 후 다시 확인해 주세요.");
      }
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
        () => save(checked),
        () => completeCheckout(lines, () => save(checked)),
      );
      setReceipt(order);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : "테스트 주문을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setSubmitting(false);
    }
  }

  return { quote, ready, receipt, history, submitting, error: result.error || (invalid ? "주문할 상품의 가격과 옵션을 다시 확인해 주세요." : error), placeOrder, showHistory, key };
}
