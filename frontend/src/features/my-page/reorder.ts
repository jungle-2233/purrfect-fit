import type { CartLine } from "@/entities/cart/types";

export function reorderHref({ productId, optionId }: Pick<CartLine, "productId" | "optionId">, soldOut?: boolean) {
  const detail = "/products/" + encodeURIComponent(productId);
  if (soldOut) return detail + "/alternatives";
  if (!optionId) return detail;
  return "/order?" + new URLSearchParams({ product: productId, optionId });
}
