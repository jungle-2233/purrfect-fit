import { exclusionReason } from "../recommendationPanel";
import type { ShoppingProduct } from "../types";

/** 추천에서 빠진 상품과 그 이유 */
export function ExcludedList({ items, title }: { items: ShoppingProduct[]; title: string }) {
  return (
    <details className="rounded-[22px] bg-white/55 p-4 text-[13px]">
      <summary className="cursor-pointer font-bold">{title} {items.length}개</summary>
      <ul className="mt-2 space-y-2">
        {items.map((item) => <li key={item.productId}>{item.name} · {exclusionReason(item)}</li>)}
      </ul>
    </details>
  );
}
