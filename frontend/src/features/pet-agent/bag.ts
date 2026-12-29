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
export function optionToAdd(options: ProductOption[], sizeId: string | null): ProductOption | null {
  const matches = sizeId === null ? [] : options.filter((option) => option.sizeId === sizeId);
  return matches.length === 1 && matches[0].stock > 0 ? matches[0] : null;
}
