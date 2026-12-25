"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { HeartIcon } from "@/components/HeartIcon";
import { useWishlist } from "@/entities/product/useWishlist";
import { CART_LIMIT } from "@/entities/cart/cart";
import { useProductOptions } from "../hooks/useProductOptions";
import type { Product } from "../types";

function SoldOutButtons({ productId }: { productId: string }) {
  return (
    <>
      <button type="button" disabled className="flex-1 rounded-xl bg-surface-muted py-4 font-bold text-foreground-muted">품절</button>
      <Link href={`/products/${productId}/alternatives`}
        className="flex-1 rounded-xl bg-safe py-4 text-center font-bold text-white hover:opacity-90">
        대체 상품 보기
      </Link>
    </>
  );
}

export function ProductOptions({ item, vest, children }: {item: Product; vest: boolean; children?: ReactNode}) {
  const { liked, toggle } = useWishlist(item.productId);
  const {
    choice, select, quantity, changeQuantity, total, available, exceedsLimit,
    added, dismiss, canAdd, addToCart, openCart, error,
  } = useProductOptions(item);

  return (
    <>
      {added && (
        <div role="status" className="fixed top-24 left-1/2 z-50 w-[min(360px,90vw)] -translate-x-1/2 rounded-xl border border-surface-border bg-white p-5 text-center shadow-xl">
          <button type="button" aria-label="담기 알림 닫기" onClick={dismiss}
            className="absolute top-2 right-3 text-xl">
            ×
          </button>
          <p className="mb-3 text-sm">상품이 장바구니에 담겼습니다</p>
          <button type="button" aria-haspopup="dialog" onClick={openCart}
            className="rounded-lg border border-safe px-5 py-2 text-sm font-bold text-safe">
            장바구니 바로가기 ›
          </button>
        </div>
      )}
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
      <div className="mt-4 flex items-center justify-between">
        <div role="group" aria-label="구매 수량" className="flex items-center rounded-lg border border-surface-border">
          <button type="button" aria-label="수량 줄이기" disabled={quantity <= 1}
            onClick={() => changeQuantity(-1)} className="size-10 disabled:opacity-30">
            −
          </button>
          <span className="w-10 text-center" aria-live="polite">{quantity}</span>
          <button type="button" aria-label="수량 늘리기" disabled={quantity >= CART_LIMIT}
            onClick={() => changeQuantity(1)} className="size-10 disabled:opacity-30">
            +
          </button>
        </div>
        <span className="text-sm">총 {quantity}개</span>
      </div>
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
      {children}
      <div aria-live="polite" className="my-5 flex items-center justify-between border-t border-surface-border pt-4">
        <span>선택한 옵션 · {choice}</span>
        <strong className="text-xl">{total}</strong>
      </div>
      <div className="flex gap-2">
        <button type="button" aria-label="찜하기" aria-pressed={liked} onClick={toggle}
          className="grid shrink-0 place-items-center rounded-xl border border-surface-border bg-white px-3">
          <HeartIcon filled={liked} />
        </button>
        {item.soldOut && <SoldOutButtons productId={item.productId} />}
        {!item.soldOut && <button type="button" disabled={!canAdd} onClick={addToCart}
          className="flex-1 rounded-xl border border-safe py-4 font-bold text-safe enabled:hover:bg-safe-soft disabled:opacity-60">
          장바구니 담기
        </button>}
        {!item.soldOut && (available ? (
          <Link href={{ pathname: "/order", query: { product: item.productId, option: choice, quantity } }}
            className="flex-1 rounded-xl bg-safe py-4 text-center font-bold text-white hover:opacity-90">
            즉시 구매
          </Link>
        ) : (
          <button type="button" disabled className="flex-1 rounded-xl bg-safe py-4 font-bold text-white opacity-60">즉시 구매</button>
        ))}
      </div>
      {item.soldOut ? <p className="mt-2 text-sm">지금은 품절이라 살 수 없어요. (예시)</p>
        : !available && <p className="mt-2 text-sm">가격 확인 후 구매할 수 있어요.</p>}
      {exceedsLimit && (
        <p className="mt-3 text-sm">최대 {CART_LIMIT}개까지 담을 수 있어요. <button type="button" className="underline" aria-haspopup="dialog" onClick={openCart}>장바구니 보기</button></p>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </>
  );
}
