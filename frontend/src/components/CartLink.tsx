"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCart } from "@/entities/cart/useCart";

export function CartLink() {
  const { count } = useCart();
  const router = useRouter();

  function openCart() {
    const { pathname, search, hash } = window.location;
    router.push(`/cart?from=${encodeURIComponent(pathname + search + hash)}`);
  }
  return (
    <Link href="/cart" aria-label={`장바구니 ${count}개`}
      onNavigate={event => {
        event.preventDefault();
        openCart();
      }}
      className="relative flex items-center gap-2 hover:opacity-80">
      <Image src="/figma-1223/icon-bag.svg" alt="" width={22} height={22} />
      {count > 0 && (
        <span className="absolute -top-2 left-3 grid size-[18px] place-items-center rounded-full bg-brand text-[11px] font-bold text-white">
          {count}
        </span>
      )}
      <span className="hidden lg:inline">장바구니</span>
    </Link>
  );
}
