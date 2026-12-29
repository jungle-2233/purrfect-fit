import { getProduct, listProducts, purchaseProduct, type ProductDetail, type ProductSummary } from "@/entities/product/api";
import { ApiError } from "@/lib/apiClient";
import type { ComparisonProduct } from "./alternatives";
import { readIngredients } from "./ingredientNames";

export function comparisonProduct(detail: ProductDetail): ComparisonProduct {
  const item = purchaseProduct(detail);
  const chosen = item.options.find(opt => opt.name === item.selected);
  const unitPrice = item.unitPrice + (chosen?.extraPrice ?? 0);
  // 비교에만 적용한다. 상세 원료와 알레르기 판정에는 전체 원료를 유지한다.
  const comparable = detail.ingredients.filter(({ ingredientCode }) =>
    ingredientCode !== "additive" && ingredientCode !== "vegetable_glycerin");
  const mainNames = readIngredients(comparable, detail.rawIngredients)
    .flatMap(row => row.readAs ? row.readAs.split(", ") : [row.rawName]);
  return { ...item, unitPrice, price: unitPrice.toLocaleString("ko-KR") + "원",
    mainNames: [...new Set(mainNames)] };
}

// 품절 상품이 많아도 같은 분류의 최신 3페이지까지만 조회한다.
const MAX_CANDIDATE_PAGES = 3;

async function* candidatePages(original: ProductDetail) {
  const seen = new Set([original.productId]);
  for (let page = 1; page <= MAX_CANDIDATE_PAGES; page++) {
    const { items, total, pageSize } = await listProducts("", original.category, "latest", page);
    const available = items.filter(row => {
      if (seen.has(row.productId) || row.category !== original.category || row.isSoldOut) return false;
      seen.add(row.productId);
      return true;
    });
    yield available;
    if (!items.length || page * pageSize >= total) break;
  }
}

export async function relatedItems(original: ProductDetail) {
  const result: ProductSummary[] = [];
  for await (const items of candidatePages(original)) {
    result.push(...items.slice(0, 4 - result.length));
    if (result.length === 4) break;
  }
  return result;
}

// 후보별 상세·판정·후기 요청이 무한히 늘지 않도록 최근 구매 가능한 여섯 개를 비교한다.
const LIMIT = 6;
export async function loadCandidates(original: ProductDetail) {
  const others: ComparisonProduct[] = [];
  for await (const available of candidatePages(original)) {
    while (available.length && others.length < LIMIT) {
      const batch = available.splice(0, LIMIT - others.length);
      const details = await Promise.all(batch.map(async row => {
        try {
          const detail = await getProduct(row.productId);
          if (detail.category === original.category && detail.productId === row.productId) return comparisonProduct(detail);
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        }
      }));
      for (const item of details) if (item && !item.soldOut) others.push(item);
    }
    if (others.length === LIMIT) break;
  }
  return others;
}
