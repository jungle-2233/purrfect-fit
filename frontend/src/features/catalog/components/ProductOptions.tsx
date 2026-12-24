"use client";

import Link from "next/link";
import { HeartIcon } from "./HeartIcon";
import { useWishlist } from "../hooks/useWishlist";
import { useState } from "react";
import { useCartDialog } from "@/components/CartDialog";
import { CART_LIMIT, won } from "@/entities/cart/cart";
import { useCart } from "@/entities/cart/useCart";
import type { Product } from "../types";

export function ProductOptions({ item, vest }: {item: Product; vest: boolean}) {
  const { liked, toggle } = useWishlist(item.productId);
  const [choice, select] = useState(item.selected);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const { count, dispatch, error, ready } = useCart();
  const { open } = useCartDialog();
  const available = item.unitPrice !== null;

  function addToCart() {
    if (!ready || !available || count >= CART_LIMIT) return;
    if (!dispatch({ type: "add", productId: item.productId, option: choice, quantity })) return;
    setAdded(true);
  }
  return (
    <>
      {added && (
        <div role="status" className="fixed top-24 left-1/2 z-50 w-[min(360px,90vw)] -translate-x-1/2 rounded-xl border border-surface-border bg-white p-5 text-center shadow-xl">
          <button type="button" aria-label="담기 알림 닫기" onClick={() => setAdded(false)} className="absolute top-2 right-3 text-xl">×</button>
          <p className="mb-3 text-sm">상품이 장바구니에 담겼습니다</p>
          <button type="button" onClick={() => { setAdded(false); open(); }}
            className="rounded-lg border border-safe px-5 py-2 text-sm font-bold text-safe">장바구니 바로가기 ›</button>
        </div>
      )}
      <fieldset className="mt-6">
        <legend className="mb-2 font-bold">{item.option}</legend>
        <div className="mb-4 flex items-center justify-between">
        <div role="group" aria-label="구매 수량" className="flex items-center rounded-lg border border-surface-border">
          <button type="button" aria-label="수량 줄이기" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)} className="size-10 disabled:opacity-30">−</button>
          <span className="w-10 text-center" aria-live="polite">{quantity}</span>
          <button type="button" aria-label="수량 늘리기" disabled={quantity >= CART_LIMIT} onClick={() => setQuantity(quantity + 1)} className="size-10 disabled:opacity-30">+</button>
        </div>
        <span className="text-sm">총 {quantity}개</span>
      </div>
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
        <span>선택한 옵션 · {choice}</span><strong className="text-xl">{item.unitPrice === null ? item.price : won(item.unitPrice * quantity)}</strong>
      </div>
      <div className="flex gap-2">
        <button type="button" aria-label="찜하기" aria-pressed={liked} onClick={toggle}
          className="grid shrink-0 place-items-center rounded-xl border border-surface-border bg-white px-3">
          <HeartIcon filled={liked} />
        </button>
        <button type="button" disabled={!ready || !available || count + quantity > CART_LIMIT} onClick={addToCart}
          className="flex-1 rounded-xl border border-safe py-4 font-bold text-safe enabled:hover:bg-safe-soft disabled:opacity-60">
          장바구니 담기
        </button>
        {available ? (
          <Link href={{ pathname: "/order", query: { product: item.productId, option: choice, quantity } }}
            className="flex-1 rounded-xl bg-safe py-4 text-center font-bold text-white hover:opacity-90">
            즉시 구매
          </Link>
        ) : (
          <button type="button" disabled className="flex-1 rounded-xl bg-safe py-4 font-bold text-white opacity-60">즉시 구매</button>
        )}
      </div>
      {!available && <p className="mt-2 text-sm">가격 확인 후 구매할 수 있어요.</p>}
      {count + quantity > CART_LIMIT && (
        <p className="mt-3 text-sm">최대 {CART_LIMIT}개까지 담을 수 있어요. <button type="button" className="underline" onClick={open}>장바구니 보기</button></p>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </>
  );
}
