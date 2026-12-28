import Link from "next/link";
import type { ReactNode } from "react";
import { ProductLine } from "./ProductLine";

/** 목록의 오른쪽 버튼 모양. 버튼과 링크가 함께 쓴다. */
export const rowAction = "inline-flex h-12 cursor-pointer items-center justify-center rounded-[10px] border border-(--line) px-7 text-sm sm:px-2 font-bold whitespace-nowrap hover:border-(--brand) disabled:cursor-not-allowed disabled:opacity-40";

type Props = { productId: string; name: string; option: string; imageUrl?: string; info: ReactNode; children: ReactNode };

/** 산 상품 한 줄: 상품, 설명(info), 할 수 있는 일(children). 후기 모음과 주문 · 배송이 함께 쓴다. */
export function PurchaseRow({ productId, name, option, imageUrl, info, children }: Props) {
  return (
    <li className="grid items-center gap-4 py-6 sm:grid-cols-[1fr_auto_auto] sm:gap-8">
      <Link href={`/products/${encodeURIComponent(productId)}`} className="min-w-0 hover:underline">
        <ProductLine productId={productId} name={name} option={option} imageUrl={imageUrl} />
      </Link>
      <div className="text-sm text-(--sub) sm:text-right">{info}</div>
      <div className="flex flex-wrap items-center gap-2 sm:w-36 sm:flex-col sm:items-stretch">{children}</div>
    </li>
  );
}
