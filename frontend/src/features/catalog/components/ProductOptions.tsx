"use client";

import Link from "next/link";
import { HeartIcon } from "./HeartIcon";
import { useWishlist } from "@/entities/product/useWishlist";
import { useState } from "react";
import { useCartDialog } from "@/components/CartDialog";
import { CART_LIMIT } from "@/entities/cart/cart";
import { useCart } from "@/entities/cart/useCart";
import type { Product } from "../types";

export function ProductOptions({ item, vest }: {item: Product; vest: boolean}) {
  const { liked, toggle } = useWishlist(item.productId);
  const [choice, select] = useState(item.selected);
  const { count, dispatch, error, ready } = useCart();
  const { open } = useCartDialog();
  const available = item.unitPrice !== null;

  function addToCart() {
    if (!ready || !available || count >= CART_LIMIT) return;
    if (!dispatch({ type: "add", productId: item.productId, option: choice })) return;
    open();
  }
  return (
    <>
      <fieldset className="mt-6">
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
      <div className="flex gap-2">
        <button type="button" aria-label="찜하기" aria-pressed={liked} onClick={toggle}
          className="grid shrink-0 place-items-center rounded-xl border border-surface-border bg-white px-3">
          <HeartIcon filled={liked} />
        </button>
        <button type="button" aria-haspopup="dialog" disabled={!ready || !available || count >= CART_LIMIT} onClick={addToCart}
          className="flex-1 rounded-xl border border-safe py-4 font-bold text-safe enabled:hover:bg-safe-soft disabled:opacity-60">
          장바구니 담기
        </button>
        {available ? (
          <Link href={{ pathname: "/order", query: { product: item.productId, option: choice } }}
            className="flex-1 rounded-xl bg-safe py-4 text-center font-bold text-white hover:opacity-90">
            즉시 구매
          </Link>
        ) : (
          <button type="button" disabled className="flex-1 rounded-xl bg-safe py-4 font-bold text-white opacity-60">즉시 구매</button>
        )}
      </div>
      {!available && <p className="mt-2 text-sm">가격 확인 후 구매할 수 있어요.</p>}
      {count >= CART_LIMIT && (
        <p className="mt-3 text-sm">최대 {CART_LIMIT}개까지 담을 수 있어요. <button type="button" className="underline" onClick={open}>장바구니 보기</button></p>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </>
  );
}
