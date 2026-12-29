import { categoryName, getProduct, listProducts, purchaseProduct, type PurchaseProduct } from "@/entities/product/api";
import { pricePer100g } from "./petFit";

/** 상세 상품은 다시 조회하지 않고, 같은 종류의 최신 상품 두 개만 추가한다. */
export async function loadComparisonProducts(
  productId: string, category: string, signal: AbortSignal,
): Promise<PurchaseProduct[]> {
  const { items } = await listProducts("", category, "latest", 1);
  if (signal.aborted) return [];
  const ids = new Set<string>();
  for (const candidate of items) {
    if (candidate.productId === productId || categoryName(candidate.category) !== category) continue;
    ids.add(candidate.productId);
    if (ids.size === 2) break;
  }

  // 목록 조회 후 한 상품이 삭제되거나 비공개로 바뀌어도 나머지는 비교할 수 있다.
  const results = await Promise.allSettled([...ids].map(async id => purchaseProduct(await getProduct(id, signal))));
  return results.flatMap(result =>
    result.status === "fulfilled" && result.value.category === category ? [result.value] : []);
}

export function comparisonColumns(current: PurchaseProduct, others: PurchaseProduct[]) {
  return [current, ...others].map(comparisonColumn);
}

function comparisonColumn(product: PurchaseProduct) {
  const option = product.options.find(o => o.name === product.selected);
  const unitPrice = product.unitPrice + (option?.extraPrice ?? 0);
  const per100g = pricePer100g({ ...product, unitPrice });
  const known = per100g !== null && Number.isFinite(per100g);
  return {
    product,
    price: unitPrice.toLocaleString("ko-KR") + "원",
    weight: known ? product.selected : "확인 필요",
    per100g: known ? per100g.toLocaleString("ko-KR") + "원" : "확인 필요",
  };
}
