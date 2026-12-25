"use client";

import Image from "next/image";
import { useCartDialog } from "./CartDialog";
import { useCart } from "@/entities/cart/useCart";
import { distinctProductCount } from "@/entities/cart/cart";

export function CartLink() {
  const { lines } = useCart();
  const count = distinctProductCount(lines);
  const { open } = useCartDialog();
  return (
    <button type="button" aria-haspopup="dialog" aria-label={`장바구니 상품 ${count}종`} title="장바구니" onClick={open}
      className="relative flex cursor-pointer items-center hover:opacity-80">
      <Image src="/figma-1223/icon-bag.svg" alt="" width={22} height={22} />
      {count > 0 && (
        <span className="absolute -top-2 left-3 grid size-[18px] place-items-center rounded-full bg-brand text-[11px] font-bold text-white">
          {count}
        </span>
      )}
    </button>
  );
}
