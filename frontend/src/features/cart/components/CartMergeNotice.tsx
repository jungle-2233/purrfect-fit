"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMockSession } from "@/entities/session/useMockSession";

export function CartMergeNotice() {
  const { cartMerge, dismissCartMerge } = useMockSession();
  const pathname = usePathname();
  useEffect(() => {
    if (cartMerge?.status !== "merged") return;
    const timer = window.setTimeout(dismissCartMerge, 5000);
    return () => window.clearTimeout(timer);
  }, [cartMerge, dismissCartMerge]);

  if (!cartMerge || cartMerge.status === "pending") return null;
  const failed = cartMerge.status === "failed";
  if (failed && (pathname === "/cart" || pathname === "/order")) return null;
  return (
    <aside role={failed ? "alert" : "status"}
      className="fixed inset-x-4 bottom-6 z-[100] mx-auto w-fit max-w-full rounded-2xl bg-foreground px-5 py-3 text-sm text-white shadow-lg">
      {failed ? <Link href="/cart" className="underline">{cartMerge.message} 장바구니 열기</Link>
        : "로그인 전에 담은 상품을 기존 장바구니에 합쳤어요."}
    </aside>
  );
}
