import type { Receipt } from "@/entities/order/storage";

export function receiptProducts(items: Receipt["items"]) {
  const seen = new Set<string>();
  return items.filter(({ productId }) => {
    if (seen.has(productId)) return false;
    seen.add(productId);
    return true;
  });
}
