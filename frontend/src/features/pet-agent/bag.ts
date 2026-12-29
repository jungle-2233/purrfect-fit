import type { ProductOption, PurchaseProduct } from "@/entities/product/api";
import type { CartLine } from "@/entities/cart/types";
import type { ShoppingProduct } from "./types";

type Result = { recommended: ShoppingProduct[]; needsCheck: ShoppingProduct[] };
type Answer = { result: Pick<Result, "recommended"> | null };

/** 이 화면에서 바로 담을 수 있는 상품. 옷은 추천 사이즈가 있어야 하고, 먹는 상품은 품절만 아니면 된다. */
function canPick({ category, isSoldOut, size }: ShoppingProduct) {
  if (isSoldOut) return false;
  if (previewOf(category) === "eat") return true;
  return category === "clothes" && size.status === "fit"
    && size.recommendedSizeId !== null && size.availability === "available";
}

/** 체크를 보여 줄 상품. 확인이 필요한 것 중에서는 먹는 상품만 직접 골라 담을 수 있다. */
export function pickable({ recommended, needsCheck }: Result): ShoppingProduct[] {
  return [...recommended, ...needsCheck.filter(({ category }) => previewOf(category) === "eat")].filter(canPick);
}

/** 답변이 처음 왔을 때 골라 둘 상품. 비슷한 상품을 여러 개 담지 않게 맨 위 하나만 고르고, 확인이 필요한 상품은 고르지 않는다. */
export function firstPicks(answer: Answer | null): string[] {
  const first = answer?.result?.recommended.find(canPick);
  return first ? [first.productId] : [];
}

type Picks<A> = { answer: A; ids: string[] } | null;

/** 담은 상품만 체크를 푼다. before는 담기를 누를 때의 선택이고, 그 뒤 새 답변에서 다시 고른 것은 건드리지 않는다. */
export function picksAfterAdd<A>(now: Picks<A>, before: Picks<A>, answer: A, ids: string[], added: string[]): Picks<A> {
  if (now !== before && now?.answer !== answer) return now;
  const current = now?.answer === answer ? now.ids : ids;
  return { answer, ids: current.filter((id) => !added.includes(id)) };
}

/** 선택한 색상·사이즈를 우선한다. 사이즈 없는 먹거리는 단일 옵션만 담는다. */
export function optionToAdd(options: ProductOption[], sizeId: string | null, selected?: string): ProductOption | null {
  const matches = selected !== undefined ? options.filter(option => option.name === selected)
    : options.filter((option) => option.sizeId === sizeId);
  return matches.length === 1 && matches[0].stock > 0 ? matches[0] : null;
}

/** 담아 둔 금액에 고른 상품을 더했을 때 무료배송까지 남은 금액과 채운 비율 */
export function bagTotal(inCart: number, chosen: Pick<ShoppingProduct, "price">[], freeShipping: number) {
  const picked = chosen.reduce((sum, { price }) => sum + price, 0);
  const total = inCart + picked;
  return { inCart, picked, total, remaining: Math.max(0, freeShipping - total), percent: Math.min(100, (total / freeShipping) * 100) };
}

export function bagPickedPrices(
  chosen: ShoppingProduct[], selections: ReadonlyMap<string, string>, cartLines: CartLine[], products: PurchaseProduct[],
) {
  return chosen.flatMap(item => {
    const product = products.find(product => product.productId === item.productId);
    if (!product) return [{ price: item.price }];
    const option = optionToAdd(product.options, item.size.recommendedSizeId, selections.get(item.productId));
    if (!option || product.soldOut) return [];
    const existing = cartLines.find(line => line.productId === item.productId && line.optionId === option.optionId);
    if (existing && (existing.selected !== false || existing.quantity > option.stock)) return [];
    return [{ price: (product.unitPrice + option.extraPrice) * (existing?.quantity ?? 1) }];
  });
}

/** 강아지에게 해 볼 수 있는 것. 옷은 입히고, 먹는 상품은 먹이고, 나머지는 없다. */
export function previewOf(category: string): "wear" | "eat" | null {
  if (category === "clothes") return "wear";
  return ["food", "snack", "health"].includes(category) ? "eat" : null;
}
