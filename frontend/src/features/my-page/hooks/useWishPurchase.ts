import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/entities/cart/useCart";
import { useProducts } from "@/entities/product/useProducts";
import type { PurchaseProduct } from "@/entities/product/api";
import { useWishedIds } from "@/entities/product/useWishlist";

export type WishProduct = PurchaseProduct;

export function useWishPurchase() {
  const wished = useWishedIds();
  const router = useRouter();
  const cart = useCart();
  const [retained, retain] = useState<string[]>([]);
  const [checked, check] = useState<string[]>([]);
  const [options, setOptions] = useState<Record<string, string>>({});
  const [notice, notify] = useState<{ text: string; failed: boolean }>();

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => notify(undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const liked = new Set(wished);
  const { products: visible, ready, error, retry } = useProducts([...(wished ?? []), ...retained]);
  const canPurchase = (p: WishProduct) => ready && !error && liked.has(p.productId) && !p.soldOut && cart.ready;
  const available = visible.filter(canPurchase);
  const selected = available.filter(p => checked.includes(p.productId));
  const all = available.length > 0 && selected.length === available.length;

  function option(p: WishProduct) {
    return p.options.find(o => o.optionId === options[p.productId] && o.stock > 0)
      ?? p.options.find(o => o.stock > 0);
  }

  function purchase(requested: WishProduct[], order: boolean) {
    const targets = requested.filter(canPurchase);
    if (!targets.length) return;
    const lines = targets.map(p => {
      const choice = option(p)!;
      return { productId: p.productId, optionId: choice.optionId, option: choice.name, quantity: 1 };
    });
    if (order) {
      const params = new URLSearchParams();
      for (const line of lines) {
        params.append("product", line.productId);
        params.append("optionId", line.optionId);
      }
      router.push("/order?" + params.toString());
      return;
    }
    const added = cart.dispatch({ type: "addMany", lines }, targets);
    notify({ text: added ? "상품이 장바구니에 담겼습니다" : "", failed: !added });
  }

  return {
    visible, count: ready ? wished?.length : undefined, loadError: error, retry, all, selected, purchase, canPurchase, option, notice,
    error: cart.error, selectable: available.length > 0,
    selectAll: () => check(all ? [] : available.map(p => p.productId)),
    select: (id: string) => check(ids => ids.includes(id) ? ids.filter(v => v !== id) : [...ids, id]),
    change: (id: string, value: string) => setOptions(prev => ({ ...prev, [id]: value })),
    // 다시 찜할 수 있도록 카드는 유지하되 이전 구매 선택은 복원하지 않는다.
    onWishToggle(id: string) {
      retain(ids => ids.includes(id) ? ids : [...ids, id]);
      check(ids => ids.filter(value => value !== id));
    },
  };
}
