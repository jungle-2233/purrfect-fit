"use client";

import Image from "next/image";
import { useCartDialog } from "./CartDialog";
import { useCart } from "@/entities/cart/useCart";

export function CartLink() {
  const { count } = useCart();
  const { open } = useCartDialog();
  return (
    <button type="button" aria-haspopup="dialog" aria-label={`장바구니 ${count}개`} onClick={open}
      className="relative flex items-center gap-2 hover:opacity-80">
      <Image src="/figma-1223/icon-bag.svg" alt="" width={22} height={22} />
      {count > 0 && (
        <span className="absolute -top-2 left-3 grid size-[18px] place-items-center rounded-full bg-brand text-[11px] font-bold text-white">
          {count}
        </span>
      )}
      <span className="hidden lg:inline">장바구니</span>
    </button>
  );
}
