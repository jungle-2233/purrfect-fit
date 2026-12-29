import { useState } from "react";
import { useCart } from "@/entities/cart/useCart";
import { getProduct, purchaseProduct } from "@/entities/product/api";
import type { ShoppingProduct } from "../types";
import { optionToAdd } from "../bag";

/** 고른 상품을 한꺼번에 장바구니에 담는다. 옷은 추천 사이즈로 담는다. */
export function useBagAdd() {
  const { dispatch, ready, error } = useCart();
  const [isAdding, setIsAdding] = useState(false);
  const [notAdded, setNotAdded] = useState<{ names: string[]; hasAdded: boolean } | null>(null);

  /** 담은 상품의 productId */
  async function add(items: ShoppingProduct[], selections: ReadonlyMap<string, string>): Promise<string[]> {
    if (!ready || isAdding) return [];
    setIsAdding(true);
    setNotAdded(null);
    const details = await Promise.allSettled(items.map(({ productId }) => getProduct(productId)));
    const failed = items.filter((item, index) => {
      const detail = details[index];
      if (detail.status === "rejected") return true;
      if (detail.value.isSoldOut) return true;
      const option = optionToAdd(detail.value.options, item.size.recommendedSizeId, selections.get(item.productId));
      return !option || !dispatch(
        { type: "add", productId: item.productId, optionId: option.optionId, option: option.name },
        [purchaseProduct(detail.value)],
      );
    });
    const added = items.filter((item) => !failed.includes(item));
    if (failed.length) setNotAdded({ names: failed.map(({ name }) => name), hasAdded: added.length > 0 });
    setIsAdding(false);
    return added.map(({ productId }) => productId);
  }

  const problem = notAdded && [
    `${notAdded.names.join(", ")}은(는) 담지 못했어요.`,
    error || "상품 화면에서 옵션을 확인해 주세요.",
    notAdded.hasAdded && "나머지는 담겼어요.",
  ].filter(Boolean).join(" ");
  return { add, isAdding, ready: ready && !isAdding, problem: problem || error };
}
