"use client";

import { useState, type FormEvent } from "react";
import { validateCheckout } from "../checkout";
import type { Checkout } from "@/entities/order/storage";
import type { CartLine } from "@/entities/cart/types";
import { useCart } from "@/entities/cart/useCart";
import { summarize, selectedLines, verifyOrder } from "@/entities/cart/cart";
import type { PurchaseProduct } from "@/entities/product/api";
import { editOrder, reviewLines } from "../review";
import { orderKey, readOrders, saveReceipt, submitOrder, type Receipt } from "@/entities/order/storage";
import { useProducts, fetchProducts } from "@/entities/product/useProducts";
import { useMockSession } from "@/entities/session/useMockSession";

export function useOrder(direct?: CartLine[]) {
  const { session } = useMockSession();
  const { lines, ready: cartReady, completeCheckout } = useCart();
  const original = direct ?? selectedLines(lines);
  const key = orderKey(session?.userId);
  const source = JSON.stringify([key, original]);
  const [draft, setDraft] = useState<{
    source: string; lines: CartLine[]; products: PurchaseProduct[]; before: PurchaseProduct[];
  }>();
  const current = draft?.source === source ? draft : undefined;
  const requested = current?.lines ?? original;
  // 주문서에서 상품을 빼도 조회 키와 배송지 폼을 유지한다.
  const ids = original.map(line => line.productId);
  const result = useProducts(ids);
  const ready = cartReady && result.ready;
  const products = current?.products ?? result.products;
  const before = current?.before ?? products;
  const rows = reviewLines(requested, products, before);
  const quote = summarize(requested, products);
  const blocked = rows.some(row => row.blocked) || quote.rows.length !== requested.length;
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<Receipt>();
  const [history, setHistory] = useState<Receipt[]>();
  const [error, setError] = useState("");
  function edit(line: CartLine, quantity: number) {
    if (submitting) return;
    setDraft({ source, lines: editOrder(requested, line, quantity), products, before });
    setError("");
  }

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
    if (submitting || receipt || !ready || blocked || !quote.rows.length) return;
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
      const fresh = await fetchProducts(requested.map(line => line.productId));
      const changes = reviewLines(requested, fresh, products);
      if (changes.some(row => row.blocked || row.oldPrice != null)) {
        setDraft({ source, lines: requested, products: fresh, before: products });
        setError("주문 정보가 바뀌었어요. 상품별 변경 내용과 결제 예정 금액을 확인해 주세요.");
        return;
      }
      const checked = verifyOrder(requested, quote, fresh);
      function save(current: typeof checked) {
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
        () => completeCheckout(lines, checked, save),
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

  return { quote, rows, blocked, edit, ready, receipt, history, submitting, loadError: result.error,
    retry: result.retry, error, placeOrder, showHistory, key, revised: !!current };
}
