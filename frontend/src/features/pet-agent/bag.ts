import type { ProductOption } from "@/entities/product/api";
import type { ShoppingProduct } from "./types";

type Answer = { result: { recommended: ShoppingProduct[] } | null };

/** 추천받은 옷 가운데 바로 담을 수 있는 것. 추천 사이즈가 있고 품절이 아니어야 한다. */
export function canPick({ category, isSoldOut, size }: ShoppingProduct) {
  return category === "clothes" && !isSoldOut && size.status === "fit"
    && size.recommendedSizeId !== null && size.availability === "available";
}

/** 답변이 처음 왔을 때 골라 둘 옷. 비슷한 옷을 여러 벌 담지 않게 맨 위 한 벌만 고른다. */
export function firstPicks(answer: Answer | null): string[] {
  const first = answer?.result?.recommended.find(canPick);
  return first ? [first.productId] : [];
}

/** 추천 사이즈로 담을 옵션. 품절이거나, 색상처럼 직접 골라야 할 것이 남았으면 null */
export function optionToAdd(options: ProductOption[], sizeId: string | null, selected?: string): ProductOption | null {
  const matches = selected !== undefined ? options.filter(option => option.name === selected)
    : sizeId === null ? [] : options.filter((option) => option.sizeId === sizeId);
  return matches.length === 1 && matches[0].stock > 0 ? matches[0] : null;
}

/** 담아 둔 금액에 고른 상품을 더했을 때 무료배송까지 남은 금액과 채운 비율 */
export function bagTotal(inCart: number, chosen: Pick<ShoppingProduct, "price">[], freeShipping: number) {
  const picked = chosen.reduce((sum, { price }) => sum + price, 0);
  const total = inCart + picked;
  return { inCart, picked, total, remaining: Math.max(0, freeShipping - total), percent: Math.min(100, (total / freeShipping) * 100) };
}

/** 강아지에게 해 볼 수 있는 것. 옷은 입히고, 먹는 상품은 먹이고, 나머지는 없다. */
export function previewOf(category: string): "wear" | "eat" | null {
  if (category === "clothes") return "wear";
  return ["food", "snack", "health"].includes(category) ? "eat" : null;
}
