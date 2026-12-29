import type { ProductDetail } from "@/entities/product/api";
import { toDateString } from "@/lib/date";
import type { FrequentPurchase, MyOrder } from "./types";

const FREQUENT_TIMES = 2;

/** 두 번 이상 주문한 상품을 많이 주문한 순서로 돌려준다. 한 주문에서 여러 개를 사도 한 번으로 센다. */
export function frequentPurchases(orders: MyOrder[]): FrequentPurchase[] {
  const found = new Map<string, FrequentPurchase>();
  for (const { createdAt, items } of [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const lastOn = toDateString(new Date(createdAt));
    for (const { productId, option, optionId, name, imageUrl } of new Map(items.map((item) => [item.productId, item])).values()) {
      const saved = found.get(productId);
      if (saved) saved.times += 1;
      else found.set(productId, { productId, option, optionId, name, imageUrl, times: 1, lastOn });
    }
  }
  return [...found.values()]
    .filter(({ times }) => times >= FREQUENT_TIMES)
    .sort((a, b) => b.times - a.times || b.lastOn.localeCompare(a.lastOn));
}

/** 서로 다른 페이지에 한 번씩 주문한 상품도 포함한다. */
export async function readFrequent(
  fetchPage: (before?: string) => Promise<{ orders: MyOrder[]; hasMore: boolean }>,
  signal: AbortSignal,
) {
  const orders = new Map<string, MyOrder>();
  let before: string | undefined;
  while (true) {
    signal.throwIfAborted();
    const page = await fetchPage(before);
    const count = orders.size;
    for (const order of page.orders) orders.set(order.orderId, order);
    if (!page.hasMore) break;
    if (orders.size === count) throw new Error("다음 주문을 불러올 수 없어요.");
    before = page.orders.at(-1)?.orderId;
  }
  return frequentPurchases([...orders.values()]);
}

export function currentPurchase(item: FrequentPurchase, product: ProductDetail) {
  const option = product.options.find(o => o.optionId === item.optionId);
  const soldOut = product.isSoldOut || !product.options.some(o => o.stock > 0);
  // 다시 담기는 이름으로 옵션을 찾으므로 이름이 중복된 경우 상세에서 다시 고른다.
  const canAdd = !soldOut && !!option && option.stock > 0 &&
    product.options.filter(o => o.name === option.name).length === 1;
  return {
    ...item, name: product.name, brand: product.brand, imageUrl: product.imageUrl || item.imageUrl,
    option: option?.name ?? item.option,
    price: option ? (product.price + option.extraPrice).toLocaleString("ko-KR") + "원" : null,
    status: soldOut ? "soldOut" as const : canAdd ? "available" as const : "choose" as const,
  };
}
