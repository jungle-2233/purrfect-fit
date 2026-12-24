"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { won } from "@/entities/cart/cart";
import { useOrder } from "../hooks/useOrder";

export function OrderScreen() {
  const { quote, ready, receipt, error, placeOrder } = useOrder();
  const quoteKey = JSON.stringify(quote.rows.map(({ line, amount }) => [line, amount]));
  const [approvedQuote, setApprovedQuote] = useState<string>();
  const approved = approvedQuote === quoteKey;

  return (
    <main className="mx-auto w-full max-w-[1240px] px-5 py-9">
      {error && <p role="alert" className="mb-4 rounded-xl bg-danger-soft p-4 text-danger">{error}</p>}
      {receipt ? (
        <section className="mx-auto max-w-[800px] space-y-5">
          <div role="status" className="rounded-2xl bg-white p-6">
            <h1 className="text-2xl font-black">주문이 완료됐어요</h1>
            <p className="mt-2 break-all text-sm text-foreground-muted">주문 번호 {receipt.id}</p>
            <p className="mt-2 font-bold text-safe">테스트 결제 완료</p>
          </div>
          <Image src="/figma-1223/kong-front.png" alt="콩이" width={300} height={370}
            className="mx-auto h-64 w-auto object-contain" />
          <div className="flex justify-between rounded-2xl bg-white p-5 font-bold">
            <span>주문한 상품 {receipt.items.reduce((n, item) => n + item.quantity, 0)}개</span>
            <span>{won(receipt.total)}</span>
          </div>
          <div className="grid gap-3">
            <Link href="/pet-agent" className="rounded-2xl bg-brand p-4 text-center font-bold text-white">콩이 화면으로</Link>
          </div>
        </section>
      ) : (
        <>
          <div className="mb-6">
            <Link href="/cart" className="text-sm text-foreground-muted underline">장바구니로</Link>
            <h1 className="mt-2 text-3xl font-black">주문 확인</h1>
            <p className="mt-2 text-sm text-foreground-muted">담은 상품과 테스트 결제 금액을 확인해 주세요.</p>
          </div>
          {!ready ? <p role="status">주문 상품을 불러오고 있어요.</p> : !quote.rows.length ? (
            <div className="space-y-4 rounded-2xl bg-white p-6">
              <p>주문할 상품이 없어요.</p>
              <Link href="/products" className="font-bold underline">상품 둘러보기</Link>
            </div>
          ) : (
            <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_420px]">
              <section className="space-y-3">
                <h2 className="text-xl font-black">주문 상품</h2>
                <ul className="space-y-3">{quote.rows.map(({ product, line, amount }) => (
                  <li key={line.productId + ":" + line.option} className="flex items-center gap-4 rounded-xl border border-surface-border bg-white p-3">
                    <div className="relative size-[72px] shrink-0 overflow-hidden rounded-lg bg-surface">
                      <Image src={product.imageUrl} alt="" fill sizes="72px" className={product.imageFit === "contain" ? "object-contain" : "object-cover"} />
                    </div>
                    <div className="flex-1">
                      <p className="font-bold">{product.name}</p>
                      <p className="text-sm text-foreground-muted">{line.option} · {line.quantity}개</p>
                    </div>
                    <strong>{won(amount)}</strong>
                  </li>
                ))}</ul>
              </section>
              <section className="rounded-2xl border border-surface-border bg-white p-5">
                <h2 className="mb-5 text-xl font-black">결제 금액</h2>
                <dl className="space-y-3">
                  <div className="flex justify-between"><dt>상품 금액</dt><dd>{won(quote.subtotal)}</dd></div>
                  <div className="flex justify-between"><dt>배송비</dt><dd>{quote.shipping ? won(quote.shipping) : "무료"}</dd></div>
                  <div className="flex justify-between border-t border-surface-border pt-3 font-black"><dt>결제 예정 금액</dt><dd>{won(quote.total)}</dd></div>
                </dl>
                <label className="mt-6 flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 accent-safe" checked={approved}
                    onChange={event => setApprovedQuote(event.target.checked ? quoteKey : undefined)} />
                  상품과 금액을 확인했으며 테스트 주문에 동의해요.
                </label>
                <button type="button" disabled={!approved} onClick={placeOrder}
                  className="mt-4 w-full rounded-xl bg-safe px-4 py-3 font-bold text-white disabled:opacity-50">테스트 결제하기</button>
                <p className="mt-3 text-xs text-foreground-muted">실제 결제는 발생하지 않아요.</p>
              </section>
            </div>
          )}
        </>
      )}
    </main>
  );
}
