"use client";

import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { beginAttempt, lookupPending, readAttempt, restoreCheckout } from "../orderAttempt";
import { validateCheckout } from "../checkout";
import type { Checkout } from "@/entities/order/storage";
import type { CartLine } from "@/entities/cart/types";
import { clearGuestCheckout, restoreGuestCheckout } from "@/entities/cart/guestCart";
import { useCart } from "@/entities/cart/useCart";
import { summarize, selectedLines, verifyOrder } from "@/entities/cart/cart";
import type { PurchaseProduct } from "@/entities/product/api";
import { checkChanges, editOrder, reviewLines } from "../review";
import { orderKey, type Receipt } from "@/entities/order/storage";
import { useProducts, fetchProducts } from "@/entities/product/useProducts";
import { getAuthSnapshot } from "@/entities/session/sessionStore";
import { ApiError } from "@/lib/apiClient";
import { createOrder, fetchPurchases, lookupAttempt, type Purchase } from "../api";

type RecoveryResult = Awaited<ReturnType<typeof lookupPending>> & { missingReceipt?: boolean };

function recoverOrder(key: string, userId: string) {
  return lookupPending(key, attemptKey => lookupAttempt(userId, attemptKey));
}

// 같은 키의 이전 요청이 먼저 저장된 충돌이면 상품 재확인 대신 실제 영수증을 복구한다.
async function resolveConflict(
  key: string, userId: string,
  onSaved: (result: Awaited<ReturnType<typeof recoverOrder>>) => void,
  onFailure: () => void,
) {
  const result = await recoverOrder(key, userId).catch(() => null);
  if (result && !result.saved) return false;
  if (result) onSaved(result);
  else onFailure();
  return true;
}

export function useOrder(userId: string, direct?: CartLine[], guestId?: string) {
  const { lines, ready: cartReady, dispatch } = useCart();
  const guest = guestId && cartReady ? restoreGuestCheckout(guestId, userId, lines) : null;
  const original = direct ?? (guestId ? guest ?? [] : selectedLines(lines));
  const key = orderKey(userId);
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
  const [history, setHistory] = useState<Purchase[]>();
  const [error, setError] = useState("");
  function edit(line: CartLine, quantity: number) {
    if (submitting) return;
    setDraft({ source, lines: editOrder(requested, line, quantity), products, before,
      prices: current?.prices, hadShortage: blocked || !!current?.hadShortage });
    setError("");
  }

  const [recovery, setRecovery] = useState<"checking" | "ready" | "failed" | "missing">("checking");

  function complete(order: Receipt, attempt: NonNullable<ReturnType<typeof readAttempt>>, mismatch = false) {
    setReceipt(order);
    setRecovery("ready");
    setError("");
    if (mismatch) {
      setError("수정 전 주문이 먼저 완료됐어요. 변경한 내용은 적용되지 않았고 장바구니는 그대로 두었어요.");
    } else if (attempt.cart && !dispatch({
      type: "purchased", expected: attempt.cart, items: order.items, guestSelection: attempt.guestCheckout?.lines,
    })) {
      setError("주문은 완료됐지만 장바구니를 정리하지 못했어요. 구매한 상품을 확인해 주세요.");
    }
    try {
      if (attempt.guestCheckout) clearGuestCheckout(attempt.guestCheckout.id);
      attempt.finish();
    } catch {
      setError("주문은 완료됐어요. 브라우저의 주문 시도 기록을 정리하지 못했어요.");
    }
  }

  function applyResult({ pending, saved, mismatch, missingReceipt }: RecoveryResult) {
    if (getAuthSnapshot().session?.userId !== userId) return;
    if (saved && pending) complete(saved, pending, mismatch);
    else {
      if (saved) setReceipt(saved);
      setRecovery(missingReceipt ? "missing" : "ready");
      if (pending) setError("아직 주문 완료를 확인하지 못했어요. 다시 시도해도 먼저 처리된 주문 한 건만 저장돼요.");
    }
  }

  function recoveryFailed() {
    setRecovery("failed");
    setError("이전 주문 결과를 확인하지 못했어요. 로그인 계정과 연결 상태를 확인해 주세요.");
  }

  function retryRecovery() {
    setRecovery("checking");
    return restoreCheckout(key, guestId, id => lookupAttempt(userId, id)).then(applyResult, recoveryFailed);
  }

  const onResult = useEffectEvent(applyResult);
  const onFailure = useEffectEvent(recoveryFailed);
  useEffect(() => {
    let active = true;
    restoreCheckout(key, guestId, id => lookupAttempt(userId, id)).then(
      result => { if (active) onResult(result); },
      () => { if (active) onFailure(); },
    );
    return () => { active = false; };
  }, [key, userId, guestId]);

  async function showHistory() {
    try {
      setHistory(await fetchPurchases());
      setError("");
    } catch {
      setError("구매 기록을 불러오지 못했어요.");
    }
  }

  async function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (needsRetry || submitting || receipt || !ready || blocked || !quote.rows.length) return;
    const form = event.currentTarget;
    const checkout = readCheckout(form);
    if (checkout) await processOrder(checkout);
  }

  async function processOrder(checkout?: Checkout) {
    if (inFlight.current || submitting || receipt || !ready || blocked || !quote.rows.length) return;
    inFlight.current = true;
    setPhase(checkout ? "ordering" : "checking");
    setError("");
    try {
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
      if (!checkout) return;
      const checked = verifyOrder(requested, quote, fresh);
      const attempt = await beginAttempt(key, checkout, requested, direct ? null : lines,
        sessionStorage, guestId && guest ? { id: guestId, lines: guest } : undefined);
      if (getAuthSnapshot().session?.userId !== userId) return;
      try {
        const order = await createOrder(userId, attempt.idempotencyKey, checkout, checked.rows);
        complete(order, attempt);
      } catch (cause) {
        if (cause instanceof ApiError && cause.status < 500 && cause.status !== 408) {
          if (cause.status === 409) {
            if (await resolveConflict(key, userId, applyResult, recoveryFailed)) return;
            setFailedSource(source);
          }
          // 이번 요청이 거절되어도 앞선 요청까지 실패했다고 볼 수 없다.
          throw cause;
        }
        await retryRecovery();
      }
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : "테스트 주문을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      inFlight.current = false;
      setPhase(undefined);
    }
  }

  const returnToCart = !!guestId && recovery === "ready" && !receipt && !history && ready &&
    !result.error && (!guest || blocked);
  return { returnToCart, quote, rows, blocked, edit, ready, receipt, history, submitting, loadError: result.error,
    phase, needsRetry, recovery, recover: retryRecovery, recheck: () => processOrder(), focus: current?.focus,
    showTotalLink: !!current?.hadShortage && !blocked && rows.length > 0,
    retry: result.retry, error, placeOrder, showHistory, key, revised: !!current };
}

function readCheckout(form: HTMLFormElement) {
  const result = validateCheckout(new FormData(form));
  if ("message" in result) {
    const field = form.elements.namedItem(result.field);
    if (field instanceof HTMLInputElement) {
      field.setCustomValidity(result.message);
      field.reportValidity();
    }
    return;
  }
  return result;
}
