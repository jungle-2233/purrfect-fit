import type { DogProfile } from "@/entities/pet/types";
import { SAMPLE_CATALOG } from "@/entities/product/catalog";
import { products } from "@/entities/product/shopProducts";
import { apiRequest } from "@/lib/apiClient";
import { evaluateCatalog } from "./evaluator";
import { toHomeProduct } from "./firstProducts";
import { SAMPLE_CLOSET_PRODUCT_IDS } from "./fixtures/closet";
import { parseUserUtteranceMock } from "./parser";
import type {
  ActiveCondition,
  ChatSession,
  FirstProduct,
  HomeProduct,
  ClothingTurnResponse,
  CatalogProduct,
  ParsedUtteranceResult,
  ProductCategory,
  RecommendationEvaluationResult,
  ScenarioId,
} from "./types";

export function sendClothingTurn(
  petId: string,
  message: string,
  signal: AbortSignal,
  sessionId?: string,
) {
  return apiRequest<ClothingTurnResponse>("/api/pet-agent/turns", {
    method: "POST",
    body: { petId, message, sessionId },
    signal,
  });
}

export function fetchChatSession(petId: string, sessionId: string, signal: AbortSignal) {
  return apiRequest<ChatSession>(
    `/api/pet-agent/sessions/${encodeURIComponent(sessionId)}?${new URLSearchParams({ petId })}`,
    { signal },
  );
}

/**
 * DB에서 고른 첫 추천 상품. 알레르기 원료가 든 상품과 안 맞는 옷은 서버가 뺀다.
 * @param dressableIds 화면이 3D 옷을 갖고 있는 상품. 옷 중에서 앞에 놓인다
 */
export async function fetchFirstProducts(petId: string, dressableIds: string[]): Promise<HomeProduct[]> {
  const query = new URLSearchParams([["petId", petId], ...dressableIds.map((id) => ["dressableId", id])]);
  const { products } = await apiRequest<{ products: FirstProduct[] }>(`/api/pet-agent/products?${query}`, { cache: "no-store" });
  return products.map(toHomeProduct);
}

// BE 연결 시 이 파일의 함수 내부만 실제 API 호출로 교체하면 화면·훅 계층은 유지된다.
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
