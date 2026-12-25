import type { Receipt } from "@/entities/order/storage";
import { toDateString } from "@/lib/date";
import type { FrequentPurchase } from "./types";

const FREQUENT_TIMES = 2;

/** 두 번 이상 주문한 상품을 많이 주문한 순서로 돌려준다. 한 주문에서 여러 개를 사도 한 번으로 센다. */
export function frequentPurchases(orders: Pick<Receipt, "createdAt" | "items">[]): FrequentPurchase[] {
  const found = new Map<string, FrequentPurchase>();
  for (const { createdAt, items } of [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const lastOn = toDateString(new Date(createdAt));
    for (const { productId, option } of new Map(items.map((item) => [item.productId, item])).values()) {
      const saved = found.get(productId);
      if (saved) saved.times += 1;
      else found.set(productId, { productId, option, times: 1, lastOn });
    }
  }
  return [...found.values()]
    .filter(({ times }) => times >= FREQUENT_TIMES)
    .sort((a, b) => b.times - a.times || b.lastOn.localeCompare(a.lastOn));
}

/** 실제 구매가 있으면 같은 상품의 예시는 뺀다. */
export function withExamples(real: FrequentPurchase[], examples: FrequentPurchase[]): FrequentPurchase[] {
  const bought = new Set(real.map(({ productId }) => productId));
  return [...real, ...examples.filter(({ productId }) => !bought.has(productId))];
}
