"use client";

import { ColorSizePicker } from "@/components/ColorSizePicker";
import { hasSaleColors } from "@/entities/product/wornOption";
import type { ReactNode } from "react";
import Link from "next/link";
import { HeartIcon } from "@/components/HeartIcon";
import { useWishlist } from "@/entities/product/useWishlist";
import { useProductOptions } from "../hooks/useProductOptions";
import { products } from "@/entities/product/shopProducts";
import type { PurchaseProduct } from "@/entities/product/api";

function SoldOutButtons({ productId }: { productId: string }) {
  return (
    <>
      <button type="button" disabled className="flex-1 rounded-xl bg-surface-muted py-4 font-bold text-foreground-muted">품절</button>
      <Link href={products.some(p => p.productId === productId) ? `/products/${productId}/alternatives` : "/products"}
        className="flex-1 rounded-xl bg-safe py-4 text-center font-bold text-white hover:opacity-90">
        대체 상품 보기
      </Link>
    </>
  );
}

export function ProductOptions({ item, children, initialSizeId }: {
  item: PurchaseProduct;
  children?: ReactNode;
  initialSizeId?: string | null;
}) {
  const { liked, toggle } = useWishlist(item.productId);
  const {
    choice, selected, select, quantity, changeQuantity, total, available,
    canAdd, addToCart, error,
  } = useProductOptions(item, initialSizeId);

  return (
    <>
      {hasSaleColors(item) ? (
        <div className="mt-6">
          <ColorSizePicker key={item.productId} item={item} choice={choice} onSelect={select} />
          {selected && <p className="mt-2 text-sm text-foreground-muted">
            재고 {selected.stock}개{selected.extraPrice > 0 && " · 추가금 " + selected.extraPrice.toLocaleString("ko-KR") + "원"}
          </p>}
        </div>
      ) : (
        <fieldset className="mt-6 min-w-0">
          <legend className="mb-2 font-bold">{item.option}</legend>
          <div className="flex flex-wrap gap-2">
            {item.options.map(option => (
              <button key={option.optionId} type="button" disabled={!option.stock || item.soldOut}
                aria-pressed={option.optionId === choice} onClick={() => select(option.optionId)}
                className="max-w-full min-w-16 rounded-lg border border-[#ccd8cf] px-5 py-3 font-bold wrap-anywhere disabled:opacity-50 aria-pressed:bg-safe aria-pressed:text-white">
                {option.name}{option.extraPrice > 0 && ' +' + option.extraPrice.toLocaleString("ko-KR") + '원'}
                {option.stock && !item.soldOut ? ' · 재고 ' + option.stock + '개' : ' · 품절'}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <div className="mt-4 flex items-center justify-between">
        <div role="group" aria-label="구매 수량" className="flex items-center rounded-lg border border-surface-border">
          <button type="button" aria-label="수량 줄이기" disabled={quantity <= 1}
            onClick={() => changeQuantity(-1)} className="size-10 disabled:opacity-30">
            −
          </button>
          <span className="min-w-10 px-1 text-center" aria-live="polite">{quantity}</span>
          <button type="button" aria-label="수량 늘리기" disabled={!available || quantity >= (selected?.stock ?? 0)}
            onClick={() => changeQuantity(1)} className="size-10 disabled:opacity-30">
            +
          </button>
        </div>
        <span className="text-sm">총 {quantity}개</span>
      </div>
      {children}
      <div aria-live="polite" className="my-5 flex items-center justify-between border-t border-surface-border pt-4">
        <span className="min-w-0 wrap-anywhere">선택한 옵션 · {selected?.name ?? "없음"}</span>
        <strong className="shrink-0 text-xl">{total}</strong>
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
          <Link href={{ pathname: "/order", query: { product: item.productId, optionId: choice, quantity } }}
            className="flex-1 rounded-xl bg-safe py-4 text-center font-bold text-white hover:opacity-90">
            즉시 구매
          </Link>
        ) : (
          <button type="button" disabled className="flex-1 rounded-xl bg-safe py-4 font-bold text-white opacity-60">즉시 구매</button>
        ))}
      </div>
      {item.soldOut ? <p className="mt-2 text-sm">지금은 품절이라 살 수 없어요.</p>
        : !available && <p className="mt-2 text-sm">{hasSaleColors(item) && !selected ? "색상과 사이즈를 선택해 주세요." : "가격 확인 후 구매할 수 있어요."}</p>}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </>
  );
}
