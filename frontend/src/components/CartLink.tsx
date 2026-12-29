"use client";

import Image from "next/image";
import { useCartDialog } from "./CartDialog";
import { useCart } from "@/entities/cart/useCart";
import { distinctProductCount } from "@/entities/cart/cart";

/** 담기 알림이 이 버튼 아래에 뜬다. */
export const CART_LINK_ID = "cart-link";

/** isText면 "장바구니 2"처럼 글자와 개수를 함께 보여 준다. 휴대폰에서는 개수만 남긴다. */
export function CartLink({ isText = false }) {
  const { lines } = useCart();
  const count = distinctProductCount(lines);
  const { open } = useCartDialog();
  return (
    <button id={CART_LINK_ID} type="button" aria-haspopup="dialog" aria-label={`장바구니 상품 ${count}종`} title="장바구니" onClick={open}
      className={`relative flex cursor-pointer items-center ${isText ? "min-h-11 gap-2 rounded-full bg-white px-3.5 md:px-[18px] tabular-nums hover:bg-surface-muted" : "hover:opacity-80"}`}>
      <Image src="/figma-1223/icon-bag.svg" alt="" width={isText ? 18 : 22} height={isText ? 18 : 22} />
      {isText && <span><span className="max-md:hidden">장바구니 </span>{count}</span>}
      {!isText && count > 0 && (
        <span className="absolute -top-2 left-3 grid size-[18px] place-items-center rounded-full bg-brand text-[11px] font-bold text-white">
          {count}
        </span>
      )}
    </button>
  );
}
