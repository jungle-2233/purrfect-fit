"use client";

import { useCartDialog } from "@/components/CartDialog";

export function AuthCartButton() {
  const { open } = useCartDialog();
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={open}
      className="hidden shrink-0 cursor-pointer whitespace-nowrap hover:text-[#1f1917] md:inline"
    >
      장바구니
    </button>
  );
}
