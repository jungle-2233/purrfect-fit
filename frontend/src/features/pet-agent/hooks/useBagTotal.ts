import { FREE_SHIPPING, selectedLines, summarize } from "@/entities/cart/cart";
import { useCart } from "@/entities/cart/useCart";
import type { PurchaseProduct } from "@/entities/product/api";
import { useProducts } from "@/entities/product/useProducts";
import { bagPickedPrices, bagTotal } from "../bag";
import type { ShoppingProduct } from "../types";

/** 장바구니에서 주문하려고 선택해 둔 상품과 지금 고른 상품을 합친 금액 */
export function useBagTotal(chosen: ShoppingProduct[], selections: ReadonlyMap<string, string>, picked: PurchaseProduct[] = []) {
  const cart = useCart();
  const lines = selectedLines(cart.lines);
  const { products, ready, refreshing, error } = useProducts(lines.map(({ productId }) => productId));
  const status = error ? "failed" as const : cart.ready && (ready || refreshing) ? "ready" as const : "loading" as const;
  return { status, ...bagTotal(summarize(lines, products).subtotal, bagPickedPrices(chosen, selections, cart.lines, [...products, ...picked]), FREE_SHIPPING) };
}
