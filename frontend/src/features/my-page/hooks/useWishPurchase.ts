import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/entities/cart/useCart";
import { CART_LIMIT } from "@/entities/cart/cart";
import { products } from "@/entities/product/shopProducts";
import { useWishedProducts } from "@/entities/product/useWishlist";

export type WishProduct = (typeof products)[number];

export function useWishPurchase() {
  const wished = useWishedProducts();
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

  const liked = new Set(wished?.map(p => p.productId));
  const visible = products.filter(p => liked.has(p.productId) || retained.includes(p.productId));
  const canPurchase = (p: WishProduct) => liked.has(p.productId) && p.unitPrice !== null;
  const available = visible.filter(canPurchase);
  const selected = available.filter(p => checked.includes(p.productId));
  const all = available.length > 0 && selected.length === available.length;

  function option(p: WishProduct) {
    return options[p.productId] ?? (p.choices.includes(p.selected) ? p.selected : p.choices[0]);
  }

  function purchase(requested: WishProduct[], order: boolean) {
    const targets = requested.filter(canPurchase);
    if (!targets.length) return;
    if (targets.length > CART_LIMIT) {
      notify({ text: `한 번에 ${CART_LIMIT}개까지 선택해 주세요.`, failed: true });
      return;
    }
    const lines = targets.map(p => ({ productId: p.productId, option: option(p), quantity: 1 }));
    if (order) {
      const params = new URLSearchParams();
      for (const line of lines) {
        params.append("product", line.productId);
        params.append("option", line.option);
      }
      router.push("/order?" + params.toString());
      return;
    }
    const added = cart.dispatch({ type: "addMany", lines });
    notify({ text: added ? "상품이 장바구니에 담겼습니다" : "", failed: !added });
  }

  return {
    visible, count: wished?.length, all, selected, purchase, canPurchase, option, notice,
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
