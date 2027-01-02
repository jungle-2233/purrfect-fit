import type { ClothStatus } from "@/components/dog-3d/productClothes";
import type { ProductOption, PurchaseProduct } from "@/entities/product/api";
import type { CartLine } from "@/entities/cart/types";
import { hasPreparedClothes, plainName, splitSelection } from "@/entities/product/wornOption";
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
  const first = answer?.result?.recommended.find(item => canPick(item) && (!picksOption(item) || previewOf(item) === "eat"));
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

type SizedProduct = Pick<PurchaseProduct, "options"> & { sizes: { sizeId: string; sizeLabel: string }[] };

/** 옵션의 사이즈 이름. 사이즈표에 없으면 옵션 이름에 적힌 사이즈, 그것도 없으면 옵션 이름 */
export function sizeLabelOf({ sizes }: SizedProduct, option: ProductOption): string {
  const name = plainName(option.name);
  return sizes.find(({ sizeId }) => sizeId === option.sizeId)?.sizeLabel ?? splitSelection(name).size ?? name;
}

/** 입혀 보거나 카드에서 직접 고른 사이즈(label)로 담을 옵션. 그 사이즈를 살 수 없으면 다른 사이즈를 대신 담지 않고 null */
export function sizedOption(product: SizedProduct, sizeId: string | null, label?: string, pickedId?: string): ProductOption | null {
  const { options, sizes } = product;
  const option = checkedOption(options, sizeId, pickedId);
  if (!label || options.length === 1 || (option && sizeLabelOf(product, option) === label)) return option;
  const matches = options.filter(one => sizeLabelOf(product, one) === label);
  if (!matches.length && !sizes.length) return option; // 사이즈표가 없는 옷은 3D 사이즈가 예시라서 따르지 않는다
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

/**
 * 강아지에게 해 볼 수 있는 것. 옷은 입히고, 먹는 상품은 먹이고, 나머지는 없다.
 * 하네스는 이동가방과 같은 산책·외출 상품이라, 3D가 준비된 상품만 옷처럼 입힌다.
 */
export function previewOf({ category, productId }: Pick<ShoppingProduct, "category" | "productId">): "wear" | "eat" | null {
  if (category === "clothes" || hasPreparedClothes(productId)) return "wear";
  return ["food", "snack", "health"].includes(category) ? "eat" : null;
}

/** 옷 사진에 붙는 글자. 3D 옷이 없으면 null이라 고르기만 한다. 아직 확인하지 못했으면 입혀 볼 수 있게 둔다. */
export function wearLabel(isOn: boolean, status?: ClothStatus): string | null {
  if (isOn) return "입는 중";
  if (status === "none") return null;
  return status === "making" ? "3D 준비 중" : "";
}

/** 지금 입혀 볼 수 있는지. 3D 옷이 있는지 모르면, 못 입혔을 때 벗겨지지 않게 다른 옷을 입고 있는 동안에는 입히지 않는다. */
export function canWear(status: ClothStatus | undefined, isWearingOther: boolean) {
  return status === "ready" || (!status && !isWearingOther);
}

/**
 * 카드를 눌렀을 때 할 일. 고르면서 바로 입히거나 먹이고, 다시 누르면 푼다.
 * 처음에 자동으로 골라 둔 상품처럼 고르고도 아직 입히거나 먹이지 않았으면(isUntried) 풀지 않고 입히거나 먹인다.
 */
export function cardTap({ isPicked, isOn, canPreview, isUntried }: Record<"isPicked" | "isOn" | "canPreview" | "isUntried", boolean>) {
  if (!isPicked) return { pick: true, preview: canPreview && !isOn };
  if (canPreview && isUntried) return { pick: false, preview: true };
  return { pick: true, preview: isOn };
}

/** 음식을 누른 기록과, 누를 때 보고 있던 답변의 상품 묶음 */
export type Tasted = { result: Result | null; ids: string[] };

/**
 * 지금 답변에서 눌러 본 음식. 답변이 새로 오면 비어 있어서, 또 골라져 있는 음식도 처음 누를 때 먹는다.
 * 선택만 바꿀 때는 result가 그대로라(useShoppingTurn의 select) 다시 누르면 선택이 풀린다.
 */
export function tastedIn({ result, ids }: Tasted, now: Result | null) {
  return result === now ? ids : [];
}

/** 입던 옷의 선택을 풀면 대신 입힐 옷: 남은 옷 중 마지막에 누른 옷 */
export function nextWorn(clothes: string[], tapped: string[], removed: string) {
  const left = clothes.filter(id => id !== removed);
  return tapped.findLast(id => left.includes(id)) ?? left.at(-1) ?? null;
}
