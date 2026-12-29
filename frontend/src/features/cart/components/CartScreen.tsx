"use client";

import type { PurchaseProduct } from "@/entities/product/api";
import { replacementOptions } from "@/entities/product/wornOption";
import { ProductLoadError } from "@/components/ProductLoadError";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { CartLine } from "@/entities/cart/types";
import { CartDeleteDialog } from "./CartDeleteDialog";
import { useCartDialog } from "@/components/CartDialog";
import { useProducts } from "@/entities/product/useProducts";
import type { CartAction } from "@/entities/cart/types";
import { rememberGuestCheckout } from "@/entities/cart/guestCart";
import { useCart } from "@/entities/cart/useCart";
import { itemCount, selectedLines, summarize, won } from "@/entities/cart/cart";
import { useMockSession } from "@/entities/session/useMockSession";
import { CartRow } from "./CartRow";
import { GuestCartNotice } from "./GuestCartNotice";
import { cartReturnPath } from "../cartReturnPath";

export function CartScreen({ from, popup = false, orderIssue }: { from?: string | string[]; popup?: boolean; orderIssue?: boolean }) {
  const { close, navigateFromCart } = useCartDialog();
  const Container = popup ? "section" : "main";
  const closeStyle = "grid size-10 place-items-center rounded-full border border-surface-border bg-surface hover:bg-surface-muted";
  const icon = <Image src="/cart/close.svg" alt="" width={16} height={16} />;
  const { session, cartMerge, retryCartMerge, cancelCartMerge } = useMockSession();
  const [checkoutError, setCheckoutError] = useState("");
  const cart = useCart();
  const { lines, count } = cart;
  const { products, ready: loaded, refreshing, retry, error: loadError } = useProducts(lines.map(line => line.productId));
  const ready = cart.ready && (loaded || refreshing);
  const error = loadError || cart.error || checkoutError;
  const dispatch = (action: CartAction) => cart.dispatch(action, products);
  const { rows } = summarize(lines, products);
  const selected = selectedLines(lines);
  const { rows: payable, subtotal, shipping, total, remaining } = summarize(selected, products);
  const unavailable = lines.filter(line => !rows.some(row =>
    row.line.optionId === line.optionId && row.line.productId === line.productId));
  const empty = !selected.length;
  const blocked = payable.length !== selected.length;
  const allSelected = selected.length === lines.length;

  const [pending, setPending] = useState<{
    expected: CartLine[];
    target: CartLine | "selected" | "all";
  }>();
  const closeHref = cartReturnPath(from, products);

  function checkout() {
    if (session) return navigateFromCart("/order");
    try {
      const id = rememberGuestCheckout(lines);
      navigateFromCart("/login?next=" + encodeURIComponent("/order?guestCheckout=" + id));
    } catch {
      setCheckoutError("주문할 상품을 저장하지 못했어요. 브라우저 저장 설정을 확인해 주세요.");
    }
  }

  if (popup && ready && !session && !count && !error) return <GuestCartNotice />;

  return (
    <Container className={popup ? "min-h-[min(65dvh,640px)]" : "flex min-h-dvh flex-1 justify-center bg-[#7f7a78] p-2 sm:p-6 lg:py-[50px]"}>
      <div className="w-full max-w-[1160px] rounded-[20px] bg-white px-4 pt-5 pb-10 sm:px-8">
        <header className="mb-6 flex items-center justify-between">
          <h1 className="text-[22px] font-black">장바구니</h1>
          {popup ? (
            <button type="button" onClick={close} aria-label="장바구니 닫기" className={closeStyle}>{icon}</button>
          ) : (
            <Link href={closeHref} replace aria-label="장바구니 닫기" className={closeStyle}>{icon}</Link>
          )}
        </header>
        {orderIssue && <p role="alert" className="mb-4 text-danger">
          로그인 전에 선택한 상품을 주문할 수 없어요. 옵션과 수량, 재고를 다시 확인해 주세요.
        </p>}
        {loadError ? <ProductLoadError message={loadError} retry={retry} /> : error && <p role="alert" className="mb-4 text-danger">{error}</p>}
        {cartMerge?.status === "failed" ? (
          <div className="space-y-4 p-5">
            <p role="alert">{cartMerge.message}</p>
            <button type="button" className="rounded-xl bg-brand px-4 py-3 font-bold text-white"
              onClick={() => void retryCartMerge()}>장바구니 병합 다시 시도</button>
            <p className="text-sm">이번 병합을 취소하면 로그인 전 주문 선택은 해제돼요. 비회원 상품은 이 브라우저에 남아 다음 로그인이나 새로고침 때 다시 병합을 시도해요.</p>
            <button type="button" className="underline" onClick={cancelCartMerge}>이번 병합 취소하고 회원 장바구니 사용</button>
          </div>
        ) : !ready ? <p role="status">장바구니를 불러오고 있어요.</p> : !count ? (
          <EmptyCart />
        ) : loadError ? null : (
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_364px]">
            <div>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-surface-border pb-3 text-sm">
                <label className="flex cursor-pointer items-center gap-2 font-bold">
                  <input type="checkbox" className="size-5 accent-brand" checked={allSelected}
                    ref={input => { if (input) input.indeterminate = !empty && !allSelected; }}
                    onChange={event => dispatch({ type: "select", selected: event.target.checked })} />
                  전체 선택 ({selected.length}/{lines.length})
                </label>
                <div className="flex gap-3">
                  <button type="button" disabled={empty} onClick={() => setPending({ expected: lines, target: "selected" })}
                    className="py-2 disabled:opacity-40">선택 삭제</button>
                  <button type="button" onClick={() => setPending({ expected: lines, target: "all" })} className="py-2 text-danger">전체 삭제</button>
                </div>
              </div>
              <ul className="space-y-4" aria-label="담은 상품">
              {unavailable.map(line => (
                <UnavailableRow key={line.productId + ":" + line.optionId} line={line} lines={lines}
                  product={products.find(p => p.productId === line.productId)} dispatch={dispatch}
                  onRemove={() => setPending({ expected: lines, target: line })} />
              ))}
              {rows.map(({product, line, amount}) => (
                <CartRow key={line.productId + ":" + line.optionId} product={product} line={line}
                  onRemove={() => setPending({ expected: lines, target: line })}
                  amount={amount} dispatch={dispatch} />
              ))}
              </ul>
            </div>
            <aside className="space-y-4 lg:sticky lg:top-6">
              <section className="rounded-2xl bg-surface p-5 text-sm" aria-live="polite">
                <h2 className="mb-5 text-base font-bold">주문 금액</h2>
                <dl>
                  <div className="mb-3 flex justify-between">
                    <dt className="text-foreground-muted">구매 가능 상품 금액 ({itemCount(payable.map(row => row.line))}개)</dt>
                    <dd className="font-bold">{won(subtotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-foreground-muted">배송비</dt>
                    <dd className="font-bold">{!payable.length ? won(0) : shipping ? won(shipping) : "무료"}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-brand">
                  {empty ? "주문할 상품을 선택해 주세요." : blocked ? "구매 불가 상품은 금액에서 제외했어요. 옵션과 수량을 확인하거나 선택을 해제해 주세요." : remaining ? `${won(remaining)} 더 담으면 무료배송이에요.` : "50,000원 이상이라 배송비가 무료예요."}
                </p>
                <div className="mt-5 flex items-center justify-between border-t border-surface-border pt-5 font-bold">
                  결제 예정 금액 <strong className="text-2xl font-black">{won(total)}</strong>
                </div>
                <p className="mt-3 text-xs text-foreground-muted">가격과 배송비는 주문 화면에서 다시 확인해요.</p>
              </section>
              <button type="button" disabled={empty || blocked || refreshing} onClick={checkout}
                className="h-14 w-full rounded-[18px] bg-brand font-bold text-white enabled:hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40">
                {refreshing ? "재고 확인 중…" : "선택 상품 주문하기"}
              </button>
            </aside>
          </div>
        )}
      </div>
      {pending && pending.expected === lines && (
        <CartDeleteDialog
          message={pending.target === "all" ? "장바구니의 모든 상품을 삭제할까요?"
            : pending.target === "selected" ? `선택한 상품 ${selected.length}개를 삭제할까요?`
            : "이 상품을 삭제할까요?"}
          cancel={() => setPending(undefined)}
          confirm={() => {
            setPending(undefined);
            dispatch(typeof pending.target === "string"
              ? { type: "removeMany", expected: pending.expected, all: pending.target === "all" }
              : { type: "remove", line: pending.target });
          }} />
      )}
    </Container>
  );
}

function EmptyCart() {
  const { navigateFromCart } = useCartDialog();
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-5">
      <div className="grid size-20 place-items-center rounded-full bg-surface">
        <Image src="/figma-1223/icon-bag.svg" alt="" width={34} height={34} />
      </div>
      <p className="text-lg font-bold">장바구니가 비어 있어요.</p>
      <Link href="/shop" onNavigate={event => {
          event.preventDefault();
          navigateFromCart("/shop");
        }} className="rounded-2xl bg-brand px-8 py-4 font-bold text-white hover:bg-brand-hover">
        상품 둘러보기
      </Link>
    </div>
  );
}

function UnavailableRow({ product, line, lines, dispatch, onRemove }: {
  product?: PurchaseProduct;
  line: CartLine;
  lines: CartLine[];
  dispatch: (action: CartAction) => void;
  onRemove: () => void;
}) {
  const replacements = product ? replacementOptions(product, line) : [];
  const stock = product?.soldOut ? 0 : product?.options.find(o => o.optionId === line.optionId)?.stock;
  return <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface p-4">
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={line.selected !== false}
        onChange={event => dispatch({ type: "select", line, selected: event.target.checked })} />
      {product?.name ?? "판매 중단 상품"} {line.option} · {line.quantity}개
      {replacements.length ? " · 색상 선택 필요" : stock && stock < line.quantity ? ` (남은 재고 ${stock}개)` : " · 구매 불가"}
    </label>
    {replacements.length > 0 && (
      <fieldset className="flex w-full flex-wrap gap-2">
        <legend className="mb-2">색상 옵션이 추가됐어요. 같은 사이즈에서 색상을 다시 선택해 주세요.</legend>
        {replacements.map(option => {
          const existing = lines.find(other => other.productId === line.productId && other.optionId === option.optionId);
          const remaining = option.stock - (existing?.quantity ?? 0);
          return <button key={option.optionId} type="button" disabled={remaining < line.quantity}
            className="rounded-lg border bg-white px-3 py-2 disabled:opacity-50"
            onClick={() => dispatch({ type: "change", line, optionId: option.optionId, option: option.name })}>
            {option.name}{remaining < line.quantity && (option.stock ? " (수량 초과)" : " (품절)")}
          </button>;
        })}
      </fieldset>
    )}
    {((!!stock && stock < line.quantity) || (replacements.length > 0 && line.quantity > 1)) && (
      <button type="button" className="rounded-lg border bg-white px-3 py-2"
        onClick={() => dispatch({ type: "quantity", line, delta: -1 })}>수량 줄이기</button>
    )}
    <button type="button" onClick={onRemove}>삭제</button>
  </li>;
}
