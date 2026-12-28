import type { DogProfile } from "@/entities/pet/types";
import { SAMPLE_CATALOG } from "@/entities/product/catalog";
import { products } from "@/entities/product/shopProducts";
import { evaluateCatalog } from "./evaluator";
import { SAMPLE_CLOSET_PRODUCT_IDS } from "./fixtures/closet";
import { parseUserUtteranceMock } from "./parser";
import type {
  ActiveCondition,
  CatalogProduct,
  ParsedUtteranceResult,
  ProductCategory,
  RecommendationEvaluationResult,
  ScenarioId,
} from "./types";

// 예시 진열과 옷장 전용. 실제 대화 요청은 shoppingApi.ts에서 처리한다.
export function parseUtterance(
  text: string,
  simulateAiFailure: boolean,
): ParsedUtteranceResult {
  return parseUserUtteranceMock(text, simulateAiFailure);
}

/** 내 옷장에 있는 상품. 순서는 예시 목록을 따른다. */
export function fetchClosetProducts(categoryTab: ProductCategory): CatalogProduct[] {
  return SAMPLE_CLOSET_PRODUCT_IDS.flatMap((id) =>
    SAMPLE_CATALOG.filter((product) => product.productId === id),
  ).filter((product) => categoryTab === "all" || product.category === categoryTab);
}

export function fetchRecommendations(params: {
  pet: DogProfile | null;
  activeConditions: ActiveCondition[];
  categoryTab: ProductCategory;
  pinnedIds: string[];
  previousRecommendedIds: string[];
  dismissedMismatchIds: string[];
  scenarioId: ScenarioId;
}): RecommendationEvaluationResult {
  const soldOutIds = new Set(products.filter(item => item.soldOut).map(item => item.productId));
  return evaluateCatalog({
    catalog: SAMPLE_CATALOG.filter(item => !soldOutIds.has(item.productId)),
    ...params,
  });
}
