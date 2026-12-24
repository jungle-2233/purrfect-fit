"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CART_LIMIT } from "@/entities/cart/cart";
import { useCart } from "@/entities/cart/useCart";
import type { Product } from "../types";

export function ProductOptions({ item, vest }: {item: Product; vest: boolean}) {
  const [choice, select] = useState(item.selected);
  const { count, dispatch, error, ready } = useCart();
  const router = useRouter();
  const [adding, startAdding] = useTransition();
  const available = item.unitPrice !== null;
  const cartHref = `/cart?from=${item.productId}`;

  function addToCart() {
    if (adding || !ready || !available || count >= CART_LIMIT) return;
    if (!dispatch({ type: "add", productId: item.productId, option: choice })) return;
    startAdding(() => router.push(cartHref));
  }
  return (
    <>
      <fieldset className="mt-6" disabled={adding}>
        <legend className="mb-2 font-bold">{item.option}</legend>
        <div className="flex gap-2">
          {item.choices.map(value => (
            <button key={value} type="button" aria-pressed={value === choice} onClick={() => select(value)}
              className="min-w-16 rounded-lg border border-[#ccd8cf] px-5 py-3 font-bold aria-pressed:bg-safe aria-pressed:text-white">
              {value}{vest && value === "M" && " · 콩이 추천"}
            </button>
          ))}
        </div>
      </fieldset>
      {vest && (
        <div className="mt-4 space-y-3 text-safe">
          <div className="rounded-xl bg-[#eff6f0] p-5">
            <b>콩이에게 M을 추천해요</b>
            <p className="mt-2 text-sm">가슴둘레 38cm에 옷 41cm로, 3cm 여유가 있어요.</p>
          </div>
          <div className="rounded-xl bg-safe-soft p-5">
            <b>콩이 H형 하네스와 잘 맞아요</b>
            <p className="mt-2 text-sm">같은 하네스를 쓰는 보호자가 편하게 착용했다고 작성했어요.</p>
          </div>
        </div>
      )}
      <div aria-live="polite" className="my-5 flex items-center justify-between border-t border-surface-border pt-4">
        <span>선택한 옵션 · {choice}</span><strong className="text-xl">{item.price}</strong>
      </div>
      <button type="button" disabled={adding || !ready || !available || count >= CART_LIMIT} onClick={addToCart}
        className="w-full rounded-xl bg-[#214c38] py-4 font-bold text-white enabled:hover:bg-safe disabled:opacity-60">
        {adding ? "장바구니로 이동 중…" : available ? "장바구니 담기" : "가격 확인 후 담을 수 있어요"}
      </button>
      {count >= CART_LIMIT && (
        <p className="mt-3 text-sm">최대 {CART_LIMIT}개까지 담을 수 있어요. <Link className="underline" href={cartHref}>장바구니 보기</Link></p>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </>
  );
}
