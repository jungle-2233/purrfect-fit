"use client";

import { useRef, useState, type FormEvent } from "react";
import { beginAttempt } from "../orderAttempt";
import { validateCheckout } from "../checkout";
import type { Checkout } from "@/entities/order/storage";
import type { CartLine } from "@/entities/cart/types";
import { useCart } from "@/entities/cart/useCart";
import { summarize, selectedLines, verifyOrder } from "@/entities/cart/cart";
import type { PurchaseProduct } from "@/entities/product/api";
import { checkChanges, editOrder, reviewLines } from "../review";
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
    prices?: Map<string, number>; hadShortage: boolean; focus?: { index: number };
  }>();
  const current = draft?.source === source ? draft : undefined;
  const requested = current?.lines ?? original;
  // 주문서에서 상품을 빼도 조회 키와 배송지 폼을 유지한다.
  const ids = original.map(line => line.productId);
  const result = useProducts(ids);
  const ready = cartReady && result.ready;
  const products = current?.products ?? result.products;
  const before = current?.before ?? products;
  const rows = reviewLines(requested, products, before, current?.prices);
  const quote = summarize(requested, products);
  const blocked = rows.some(row => row.blocked) || quote.rows.length !== requested.length;
  const [phase, setPhase] = useState<"checking" | "ordering">();
  const submitting = !!phase;
  const inFlight = useRef(false);
  const [failedSource, setFailedSource] = useState<string>();
  const needsRetry = failedSource === source;
  const [receipt, setReceipt] = useState<Receipt>();
  const [history, setHistory] = useState<Receipt[]>();
  const [error, setError] = useState("");
  function edit(line: CartLine, quantity: number) {
    if (submitting) return;
    setDraft({ source, lines: editOrder(requested, line, quantity), products, before,
      prices: current?.prices, hadShortage: blocked || !!current?.hadShortage });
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
    if (needsRetry || submitting || receipt || !ready || blocked || !quote.rows.length) return;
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
    await processOrder(result);
  }

  async function processOrder(checkout?: Checkout) {
    if (inFlight.current || submitting || receipt || !ready || blocked || !quote.rows.length) return;
    inFlight.current = true;
    setPhase(checkout ? "ordering" : "checking");
    setError("");
    try {
      const attempt = checkout ? await beginAttempt(key, checkout, requested, () => readOrders(key)) : null;
      if (attempt?.saved) {
        setReceipt(attempt.saved);
        attempt.finish();
        return;
      }
      let fresh: PurchaseProduct[];
      try {
        fresh = await fetchProducts(requested.map(line => line.productId));
      } catch {
        setFailedSource(source);
        return;
      }
      setFailedSource(undefined);
      const { first, prices, shortage } = checkChanges(requested, fresh, products, current?.prices);
      if (first >= 0) {
        setDraft({ source, lines: requested, products: fresh, before: products, prices,
          focus: { index: first }, hadShortage: shortage || !!current?.hadShortage });
        return;
      }
      if (!checkout || !attempt) return;
      const { idempotencyKey } = attempt;
      const checked = verifyOrder(requested, quote, fresh);
      function save(current: typeof checked) {
        const next: Receipt = {
          checkout,
          idempotencyKey,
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
      attempt.finish();
      setError("");
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : "테스트 주문을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      inFlight.current = false;
      setPhase(undefined);
    }
  }

  return { quote, rows, blocked, edit, ready, receipt, history, submitting, loadError: result.error,
    phase, needsRetry, recheck: () => processOrder(), focus: current?.focus,
    showTotalLink: !!current?.hadShortage && !blocked && rows.length > 0,
    retry: result.retry, error, placeOrder, showHistory, key, revised: !!current };
}
