import type { ProductOption, PurchaseProduct } from "@/entities/product/api";
import type { CartLine } from "@/entities/cart/types";
import type { ClothStatus } from "./try-on/api";
import type { ShoppingProduct } from "./types";

type Result = { recommended: ShoppingProduct[]; needsCheck: ShoppingProduct[] };
type Answer = { result: Pick<Result, "recommended"> | null };

/** 추천 사이즈로 담는 옷이 아니어서 옵션을 직접 고르는 상품. 신발처럼 사이즈를 판정하지 않는 옷도 포함한다. */
export function picksOption({ category, size }: ShoppingProduct) {
  return category !== "clothes" || size.status === "not_applicable";
}

/** 이 화면에서 바로 담을 수 있는 상품. 사이즈를 판정하는 옷은 추천 사이즈가 있어야 하고, 나머지는 품절만 아니면 된다. */
function canPick(item: ShoppingProduct) {
  const { isSoldOut, size } = item;
  if (isSoldOut) return false;
  return picksOption(item) || (size.status === "fit"
    && size.recommendedSizeId !== null && size.availability === "available");
}

/** 체크를 보여 줄 상품. 확인이 필요한 상품은 품절만 아니면 옵션을 직접 골라 담을 수 있다. */
export function pickable({ recommended, needsCheck }: Result): ShoppingProduct[] {
  return [...recommended.filter(canPick), ...needsCheck.filter(({ isSoldOut }) => !isSoldOut)];
}

/** 답변이 처음 왔을 때 골라 둘 상품. 비슷한 상품을 여러 개 담지 않게 맨 위 하나만 고르고, 입히거나 먹일 수 없는 상품과 확인이 필요한 상품은 고르지 않는다. */
export function firstPicks(answer: Answer | null): string[] {
  const first = answer?.result?.recommended.find(item => canPick(item) && (!picksOption(item) || previewOf(item.category) === "eat"));
  return first ? [first.productId] : [];
}

/** 선택한 색상·사이즈를 우선한다. 사이즈 없는 먹거리는 단일 옵션만 담는다. */
export function optionToAdd(options: ProductOption[], sizeId: string | null, selected?: string): ProductOption | null {
  const matches = selected !== undefined ? options.filter(option => option.name === selected)
    : options.filter((option) => option.sizeId === sizeId);
  return matches.length === 1 && matches[0].stock > 0 ? matches[0] : null;
}

/** 옵션을 직접 고르는 상품에서 담을 옵션. 직접 고르기 전에는 추천 사이즈나 하나뿐인 옵션만 정해 둔다. */
export function checkedOption(options: ProductOption[], sizeId: string | null, pickedId?: string): ProductOption | null {
  if (pickedId !== undefined) return options.find(({ optionId, stock }) => optionId === pickedId && stock > 0) ?? null;
  if (options.length === 1) return optionToAdd(options, options[0].sizeId);
  return sizeId ? optionToAdd(options, sizeId) : null;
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

/** 입혀보기 버튼의 글자. 3D 옷이 없으면 null이라 버튼을 숨긴다. 아직 확인하지 못했으면 눌러 볼 수 있게 둔다. */
export function wearLabel(isOn: boolean, status?: ClothStatus): string | null {
  if (isOn) return "벗기기";
  if (status === "none") return null;
  return status === "making" ? "3D 준비 중" : "입혀보기";
}
