"use client";

import { ProductLoadError } from "@/components/ProductLoadError";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { CartLine } from "@/entities/cart/types";
import { CartDeleteDialog } from "./CartDeleteDialog";
import { useCartDialog } from "@/components/CartDialog";
import { RoundCheckbox } from "@/components/RoundCheckbox";
import { ScrollList } from "@/components/ScrollList";
import { ShippingBar } from "@/components/ShippingBar";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useProducts } from "@/entities/product/useProducts";
import type { CartAction } from "@/entities/cart/types";
import { rememberGuestCheckout } from "@/entities/cart/guestCart";
import { useCart } from "@/entities/cart/useCart";
import { FREE_SHIPPING, itemCount, selectedLines, summarize, won } from "@/entities/cart/cart";
import { useMockSession } from "@/entities/session/useMockSession";
import { CartRow } from "./CartRow";
import { GuestCartNotice } from "./GuestCartNotice";
import { UnavailableRow } from "./UnavailableRow";
import { cartReturnPath } from "../cartReturnPath";

export function CartScreen({ from, popup = false, orderIssue }: { from?: string | string[]; popup?: boolean; orderIssue?: boolean }) {
  const { close, navigateFromCart } = useCartDialog();
  const Container = popup ? "section" : "main";
  const closeStyle = "grid size-11 shrink-0 place-items-center rounded-full bg-white/70 hover:bg-white";
  const icon = <Image src="/cart/close.svg" alt="" width={16} height={16} />;
  const { session, cartMerge, retryCartMerge, cancelCartMerge } = useMockSession();
  const [checkoutError, setCheckoutError] = useState("");
  const profile = useDogProfile();
  const petName = profile.status === "ready" ? profile.dog?.name : undefined;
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
  const payableCount = itemCount(payable.map(row => row.line));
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
    <Container className={popup ? "min-h-[min(65dvh,640px)] lg:flex lg:max-h-[92dvh] lg:flex-col" : "flex min-h-dvh flex-1 justify-center bg-background p-2 sm:p-6 lg:py-[50px]"}>
      <div className={`w-full max-w-[1080px] rounded-[32px] px-4 pt-6 pb-8 sm:px-8 sm:pt-7 ${popup ? "lg:flex lg:min-h-0 lg:flex-col" : "bg-personalized"}`}>
        <header className="mb-3.5 flex items-center justify-between gap-3">
          <h1 className="min-w-0 text-[26px] leading-[1.3] font-bold tracking-[-0.03em] wrap-anywhere">{petName ? `${petName}의 장바구니` : "장바구니"}</h1>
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
            <button type="button" className="rounded-full bg-brand px-5 py-3 font-bold text-white"
              onClick={() => void retryCartMerge()}>장바구니 병합 다시 시도</button>
            <p className="text-sm">이번 병합을 취소하면 로그인 전 주문 선택은 해제돼요. 비회원 상품은 이 브라우저에 남아 다음 로그인이나 새로고침 때 다시 병합을 시도해요.</p>
            <button type="button" className="underline" onClick={cancelCartMerge}>이번 병합 취소하고 회원 장바구니 사용</button>
          </div>
        ) : !ready ? <p role="status">장바구니를 불러오고 있어요.</p> : !count ? (
          <EmptyCart />
        ) : loadError ? null : (
          <div className={`grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px] ${popup ? "lg:min-h-0 lg:grid-rows-[minmax(0,1fr)]" : ""}`}>
            <div className={popup ? "lg:flex lg:min-h-0 lg:flex-col lg:self-stretch" : undefined}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 text-sm">
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 font-bold">
                  <RoundCheckbox checked={allSelected}
                    ref={input => { if (input) input.indeterminate = !empty && !allSelected; }}
                    onChange={event => dispatch({ type: "select", selected: event.target.checked })} />
                  전체 선택 {selected.length}/{lines.length}
                </label>
                <div className="flex text-foreground-muted">
                  <button type="button" disabled={empty} onClick={() => setPending({ expected: lines, target: "selected" })}
                    className="min-h-11 px-2.5 enabled:hover:underline disabled:opacity-40">선택 삭제</button>
                  <button type="button" onClick={() => setPending({ expected: lines, target: "all" })} className="min-h-11 pl-2.5 hover:underline">전체 삭제</button>
                </div>
              </div>
              <ScrollList scroll={popup} className="space-y-3" aria-label="담은 상품">
              {unavailable.map(line => (
                <UnavailableRow key={line.productId + ":" + line.optionId} line={line} lines={lines}
                  product={products.find(p => p.productId === line.productId)} dispatch={dispatch}
                  onRemove={() => setPending({ expected: lines, target: line })} />
              ))}
              {rows.map(({product, line, amount}) => (
                <CartRow lines={lines} key={line.productId + ":" + line.optionId} product={product} line={line}
                  onRemove={() => setPending({ expected: lines, target: line })}
                  amount={amount} dispatch={dispatch} />
              ))}
              </ScrollList>
            </div>
            <aside className="rounded-[26px] bg-white/75 px-5 pt-6 pb-5 lg:sticky lg:top-6">
              <section className="px-1 text-[15px]" aria-live="polite">
                <h2 className="mb-[18px] text-[17px] font-bold">주문 금액</h2>
                <dl className="space-y-3 tabular-nums">
                  <div className="flex justify-between">
                    <dt className="text-foreground-muted">상품 {payableCount}개</dt>
                    <dd className="font-semibold">{won(subtotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-foreground-muted">배송비</dt>
                    <dd className="font-semibold">{!payable.length ? won(0) : shipping ? won(shipping) : "무료"}</dd>
                  </div>
                </dl>
                {blocked && <p className="mt-4 text-sm text-warn">살 수 없는 상품은 금액에서 뺐어요. 옵션과 수량을 확인하거나 선택을 해제해 주세요.</p>}
                {payable.length > 0 && (
                  <div className="mt-[18px] space-y-2">
                    <p className="text-sm font-semibold text-brand tabular-nums">{remaining ? `무료배송까지 ${won(remaining)}` : "무료배송이에요"}</p>
                    {remaining > 0 && <ShippingBar percent={(subtotal / FREE_SHIPPING) * 100} />}
                  </div>
                )}
                <div className="mt-6 flex flex-wrap items-baseline justify-between gap-x-2 font-bold">
                  결제 예정 금액 <strong className="text-[26px] font-bold tracking-[-0.02em] tabular-nums">{won(total)}</strong>
                </div>
              </section>
              <button type="button" disabled={empty || blocked || refreshing} onClick={checkout}
                className="mt-5 min-h-[54px] w-full rounded-full bg-brand px-4 font-bold text-white enabled:hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-brand/10 disabled:text-foreground-muted">
                {refreshing ? "재고 확인 중…" : empty ? "주문할 상품을 골라 주세요" : blocked ? "살 수 없는 상품이 있어요" : `${payableCount}개 주문하기`}
              </button>
              <p className="mt-3 text-center text-[13px] leading-normal text-foreground-muted">가격과 배송비는 주문 화면에서 다시 확인해요.</p>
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
      <div className="grid size-20 place-items-center rounded-full bg-white/70">
        <Image src="/figma-1223/icon-bag.svg" alt="" width={34} height={34} />
      </div>
      <p className="text-lg font-bold">장바구니가 비어 있어요.</p>
      <Link href="/shop" onNavigate={event => {
          event.preventDefault();
          navigateFromCart("/shop");
        }} className="rounded-full bg-brand px-8 py-4 font-bold text-white hover:bg-brand-hover">
        상품 둘러보기
      </Link>
    </div>
  );
}
