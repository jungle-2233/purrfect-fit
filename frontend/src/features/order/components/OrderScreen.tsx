"use client";

import { ProductLoadError } from "@/components/ProductLoadError";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { products } from "@/entities/product/shopProducts";
import { won } from "@/entities/cart/cart";
import type { CartLine } from "@/entities/cart/types";
import { useOrder } from "../hooks/useOrder";
import { returnPath } from "../review";
import { CheckoutFields } from "./CheckoutFields";
import { OrderComplete } from "./OrderComplete";

const invalidMessages = {
  "invalid-quantity": ["구매 수량을 확인해 주세요", "상품 상세에서 1개 이상 선택한 뒤 다시 주문해 주세요."],
  "invalid-option": ["상품 옵션을 확인해 주세요", "상품 상세에서 옵션을 다시 선택해 주세요."],
  "invalid-product": ["주문할 상품을 확인해 주세요", "상품 목록에서 다시 선택해 주세요."],
};

export function InvalidOrder({ reason }: { reason: keyof typeof invalidMessages }) {
  const [title, description] = invalidMessages[reason];
  return (
    <main className="mx-auto w-full max-w-[800px] px-5 py-9">
      <div className="space-y-4 rounded-2xl bg-white p-6">
        <h1 className="text-2xl font-black">{title}</h1>
        <p role="alert">{description}</p>
        <Link href="/" className="inline-block font-bold underline">홈으로</Link>
      </div>
    </main>
  );
}

function TestPayment({ fromCart, phase, needsRetry, recheck }: {
  fromCart: boolean;
} & Pick<ReturnType<typeof useOrder>, "phase" | "needsRetry" | "recheck">) {
  const [approved, setApproved] = useState(fromCart);
  return (
    <>
      <label className="mt-6 flex items-start gap-2 text-sm">
        <input type="checkbox" required disabled={!!phase} className="mt-0.5 accent-safe" checked={approved}
          onChange={event => setApproved(event.target.checked)} />
        상품과 금액을 확인했으며 테스트 주문에 동의해요.
      </label>
      {needsRetry && <p role="alert" className="mt-4 rounded-xl bg-danger-soft p-3 text-sm text-danger">
        상품 정보를 불러오지 못했어요. 다시 확인한 뒤 결제해 주세요.
      </p>}
      <button type={needsRetry ? "button" : "submit"} onClick={needsRetry ? recheck : undefined}
        disabled={!!phase || (!needsRetry && !approved)} aria-live="polite"
        className="mt-4 w-full rounded-xl bg-safe px-4 py-3 font-bold text-white disabled:opacity-50">
        {phase === "checking" ? "상품 확인 중…" : phase === "ordering" ? "주문 처리 중…" :
          needsRetry ? "상품 정보 다시 확인" : "테스트 결제하기"}
      </button>
    </>
  );
}

export function OrderScreen({ direct }: { direct?: CartLine[] }) {
  const { quote, rows, blocked, edit, revised, ready, receipt, history, submitting,
    error, loadError, retry, placeOrder, showHistory, key, phase, needsRetry, recheck,
    focus, showTotalLink } = useOrder(direct);
  const notice = useRef<HTMLDivElement>(null);
  const total = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus && notice.current) {
      notice.current.focus({ preventScroll: true });
      notice.current.closest("li")?.scrollIntoView({ block: "start" });
    }
  }, [focus]);
  const quoteKey = JSON.stringify(quote.rows.map(({ line, amount }) => [line, amount]));

  return (
    <main className="mx-auto w-full max-w-[1240px] px-5 py-9">
      {!loadError && error && <p role="alert" className="mb-4 rounded-xl bg-danger-soft p-4 text-danger">{error}</p>}
      {history ? (
        <section className="mx-auto max-w-[800px] space-y-4">
          <h1 className="text-3xl font-black">구매 기록</h1>
          {!history.length && <p>아직 주문 내역이 없어요.</p>}
          {history.map(order => (
            <article key={order.id} className="rounded-2xl border border-surface-border bg-white p-5">
              <h2 className="font-bold">
                <time dateTime={order.createdAt}>
                  {new Date(order.createdAt).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short", hour12: false })}
                </time>
              </h2>
              <p className="mb-3 break-all text-xs text-foreground-muted">주문 번호 {order.id}</p>
              <ul className="space-y-2">{order.items.map(item => {
                const product = products.find(product => product.productId === item.productId);
                const imageUrl = item.imageUrl ?? product?.imageUrl;
                const imageFit = item.imageFit ?? product?.imageFit;

                return (
                  <li key={item.productId + ":" + (item.optionId ?? item.option)} className="flex items-center gap-3 py-1">
                    <Link href={`/products/${encodeURIComponent(item.productId)}`}
                      className="flex min-w-0 items-center gap-3 hover:underline">
                      {imageUrl && (
                        <span className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-surface">
                          <Image unoptimized src={imageUrl} alt="" fill sizes="56px"
                            className={imageFit === "contain" ? "object-contain" : "object-cover"} />
                        </span>
                      )}
                      <span>{item.name}</span>
                    </Link>
                    <span className="shrink-0 text-sm text-foreground-muted">{item.option} · {item.quantity}개</span>
                  </li>
                );
              })}</ul>
              <p className="mt-3 font-black">{won(order.total)}</p>
            </article>
          ))}
          <Link className="inline-block underline" href="/">홈으로</Link>
        </section>
      ) : receipt ? (
        <OrderComplete receipt={receipt} showHistory={showHistory} />
      ) : (
        <>
          <div className="mb-6">
            <Link href={returnPath(direct)} className="text-sm text-foreground-muted underline">
              {direct ? "상품 상세로" : "장바구니로"}
            </Link>
            <h1 className="mt-2 text-3xl font-black">주문서</h1>
            <p className="mt-2 text-sm text-foreground-muted">배송지와 결제 수단을 입력한 뒤 주문 내용을 확인해 주세요.</p>
          </div>
          {loadError ? <ProductLoadError message={loadError} retry={retry} /> : !ready ? <p role="status">주문 상품을 불러오고 있어요.</p> : !rows.length ? (
            <div className="space-y-4 rounded-2xl bg-white p-6">
              {!error && <p>주문할 상품이 없어요.</p>}
              <Link href={returnPath(direct)} className="inline-block rounded-xl bg-safe px-4 py-3 font-bold text-white">
                {direct ? "상품 상세로 돌아가기" : "장바구니로 돌아가기"}
              </Link>
              <button type="button" className="ml-5 font-bold underline" onClick={showHistory}>구매 기록 보기</button>
            </div>
          ) : (
            <form key={key} onSubmit={placeOrder} aria-busy={submitting} onInput={event => {
              if (event.target instanceof HTMLInputElement) event.target.setCustomValidity("");
            }} className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_420px]">
              <fieldset disabled={submitting} className="min-w-0 space-y-5">
              <section className="space-y-3">
                <h2 className="text-xl font-black">주문 상품</h2>
                <ul className="space-y-3">{rows.map(({ product, line, option, stock, price, oldPrice, optionChanged, blocked: shortage }, index) => (
                  <li key={line.productId + ":" + (line.optionId ?? line.option)}
                    className={`flex scroll-mt-44 items-center gap-3 rounded-xl border bg-white p-3 md:scroll-mt-24 ${shortage ? "border-danger" : "border-surface-border"}`}>
                    {product && <div className="relative size-[72px] shrink-0 overflow-hidden rounded-lg bg-surface">
                      <Image unoptimized src={product.imageUrl} alt="" fill sizes="72px" className={product.imageFit === "contain" ? "object-contain" : "object-cover"} />
                    </div>}
                    <div className="flex-1">
                      <p className="font-bold">{product?.name ?? "판매 중단 상품"}</p>
                      <p className="text-sm text-foreground-muted">{option} · {line.quantity}개</p>
                      <div ref={focus?.index === index ? notice : undefined} tabIndex={-1}
                        className="rounded-md text-sm font-bold focus:outline-2 focus:outline-offset-2">
                      {optionChanged && <p>옵션명이 변경됐어요.</p>}
                      {oldPrice != null && price != null && <p>
                        개당 가격 변경 <del>{won(oldPrice)}</del> → {won(price)}
                      </p>}
                      {shortage && <p className="text-sm font-bold text-danger">
                        <span className="mr-1 inline-block rounded bg-danger-soft px-1.5 py-0.5">수정 필요</span>
                        {price == null ? "판매가 중단됐거나 옵션이 없어요." : stock ? `남은 재고 ${stock}개` : "품절 · 재고 0개"}
                      </p>}
                      </div>
                      {(shortage || revised) && <div className="mt-2 flex flex-wrap gap-3 text-sm font-bold">
                        {stock > 0 && line.quantity > 1 && <button type="button" disabled={submitting}
                          className="rounded-lg bg-surface px-3 py-2" onClick={() => edit(line, Math.min(stock, line.quantity - 1))}>
                          {shortage ? `${stock}개로 줄이기` : "1개 줄이기"}
                        </button>}
                        <button type="button" disabled={submitting} className="underline" onClick={() => edit(line, 0)}>주문에서 빼기</button>
                      </div>}
                    </div>
                    {!shortage && price != null && <strong>{won(price * line.quantity)}</strong>}
                  </li>
                ))}</ul>
                {showTotalLink && <button type="button" className="w-full rounded-xl border border-safe py-3 font-bold text-safe lg:hidden"
                  onClick={() => {
                    total.current?.focus({ preventScroll: true });
                    total.current?.scrollIntoView({ block: "center" });
                  }}>새 총액 확인하기</button>}
              </section>
              <CheckoutFields />
              </fieldset>
              <section className="rounded-2xl border border-surface-border bg-white p-5 lg:sticky lg:top-24">
                <h2 className="mb-5 text-xl font-black">결제 금액</h2>
                {blocked ? <p role="alert" className="rounded-xl bg-danger-soft p-3 text-danger">
                  재고가 부족한 상품의 수량을 줄이거나 구매할 수 없는 상품을 빼면 새 결제 금액을 확인할 수 있어요.
                </p> : <>
                <dl className="space-y-3" aria-live="polite">
                  <div className="flex justify-between"><dt>상품 금액</dt><dd>{won(quote.subtotal)}</dd></div>
                  <div className="flex justify-between"><dt>배송비</dt><dd>{quote.shipping ? won(quote.shipping) : "무료"}</dd></div>
                  <div ref={total} tabIndex={-1} className="flex justify-between border-t border-surface-border pt-3 font-black"><dt>결제 예정 금액</dt><dd>{won(quote.total)}</dd></div>
                </dl>
                <TestPayment key={quoteKey} fromCart={!direct && !revised} phase={phase} needsRetry={needsRetry} recheck={recheck} />
                </>}
                <p className="mt-3 text-xs text-foreground-muted">실제 결제는 발생하지 않아요.</p>
              </section>
            </form>
          )}
        </>
      )}
    </main>
  );
}
