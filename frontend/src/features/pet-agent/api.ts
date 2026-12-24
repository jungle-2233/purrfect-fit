import type { MockPetProfile } from "@/entities/pet/types";
import { SAMPLE_CATALOG } from "@/entities/product/catalog";
import { evaluateCatalog } from "./evaluator";
import { parseUserUtteranceMock } from "./parser";
import type {
  ActiveCondition,
  ParsedUtteranceResult,
  ProductCategory,
  RecommendationEvaluationResult,
  ScenarioId,
} from "./types";

// BE 연결 시 이 파일의 함수 내부만 실제 API 호출로 교체하면 화면·훅 계층은 유지된다.
export function parseUtterance(
  text: string,
  simulateAiFailure: boolean,
): ParsedUtteranceResult {
  return parseUserUtteranceMock(text, simulateAiFailure);
}

export function fetchRecommendations(params: {
  pet: MockPetProfile | null;
  activeConditions: ActiveCondition[];
  categoryTab: ProductCategory;
  pinnedIds: string[];
  previousRecommendedIds: string[];
  dismissedMismatchIds: string[];
  scenarioId: ScenarioId;
}): RecommendationEvaluationResult {
  return evaluateCatalog({
    catalog: SAMPLE_CATALOG,
    ...params,
  });
}
