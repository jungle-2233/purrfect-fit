import type { DogProfile } from "@/entities/pet/types";
import { matchesTag, normalizeTagName } from "@/entities/product/tags";
import type {
  ActiveCondition,
  CatalogProduct,
  EvaluatedProduct,
  ProductCategory,
  RecommendationEvaluationResult,
  ScenarioId,
} from "./types";

function applyScenarioOverlay(
  catalog: CatalogProduct[],
  scenarioId: ScenarioId,
): CatalogProduct[] {
  if (scenarioId === "all_unknown") {
    return catalog.map((item) => ({
      ...item,
      sizeVerdict: "unknown",
      missingParts: item.missingParts.length > 0 ? item.missingParts : ["상세 치수 미기재"],
      unknownIngredients:
        item.category === "snack" ? ["상세참조"] : item.unknownIngredients,
    }));
  }

  if (scenarioId === "low_review_sample") {
    return catalog.map((item) => ({
      ...item,
      review: {
        sampleCount: item.review.sampleCount > 2 ? 1 : item.review.sampleCount,
        summary: null,
        sourceReviewIds: item.review.sourceReviewIds.slice(0, 1),
      },
    }));
  }

  return catalog;
}

function getAllergensToExclude(
  pet: DogProfile | null,
  activeConditions: ActiveCondition[],
): string[] {
  const fromPet = pet?.allergies.map(({ name }) => name) ?? [];
  const fromConditions = activeConditions
    .filter((cond) => cond.kind === "exclude_ingredient")
    .map((cond) => cond.value);

  return Array.from(new Set([...fromPet, ...fromConditions]));
}

function evaluateSingleProduct(
  product: CatalogProduct,
  pet: DogProfile | null,
  activeConditions: ActiveCondition[],
  categoryTab: ProductCategory,
  excludedAllergens: string[],
  pinnedIds: string[],
  previousRecommendedIds: string[],
): EvaluatedProduct | null {
  const isPinned = pinnedIds.includes(product.productId);
  const categoryCond = activeConditions.find((cond) => cond.kind === "category");
  const matchesTab =
    categoryTab === "all"
      ? !categoryCond || product.category === categoryCond.value
      : product.category === categoryTab;
  if (!matchesTab && !isPinned) {
    return null;
  }

  const reasons: string[] = [];
  const conflictReasons: string[] = [];
  let isSafetyConflict = false;

  const matchedAllergens = product.ingredients.filter((ingredient) =>
    excludedAllergens.some((allergen) => ingredient.includes(allergen)),
  );
  if (matchedAllergens.length > 0) {
    isSafetyConflict = true;
    conflictReasons.push(`제외 성분 포함: ${matchedAllergens.join(", ")}`);
  }

  if (product.alreadyPurchased) {
    conflictReasons.push(product.purchasedLabel ?? "이미 구매한 상품");
  }

  const budgetCond = activeConditions.find((cond) => cond.kind === "budget");
  if (budgetCond && product.price !== null && product.price > Number(budgetCond.value)) {
    conflictReasons.push(
      `예산 초과 (${product.price.toLocaleString("ko-KR")}원 > ${Number(
        budgetCond.value,
      ).toLocaleString("ko-KR")}원)`,
    );
  }

  const dislikeConds = [
    ...activeConditions.filter((cond) => cond.kind === "dislike_fit"),
    ...(pet?.preferences.dislike ?? []).map((value) => ({ value })),
  ];
  const seenDislikes = new Set<string>();
  for (const dislike of dislikeConds) {
    const name = normalizeTagName(dislike.value);
    if (seenDislikes.has(name)) continue;
    seenDislikes.add(name);

    if (matchesTag(product, dislike.value)) {
      conflictReasons.push(`비선호 요소 포함: ${dislike.value}`);
    } else if (name === "다리 끼움" && product.tags.includes("no_leg_insertion")) {
      reasons.push("다리 끼움 없음");
    }
  }

  const unknownReasons: string[] = [];
  if (!pet) {
    unknownReasons.push("로그인 · 반려동물 선택 전이라 적합 판정 보류");
  }
  if (product.sizeVerdict === "unknown" || product.sizeVerdict === "ambiguous") {
    unknownReasons.push(product.sizeReason);
  }
  if (product.unknownIngredients.length > 0) {
    unknownReasons.push(`모호한 원료 표기: ${product.unknownIngredients.join(", ")}`);
  }
  if (product.price === null) {
    unknownReasons.push("가격 정보 미표기");
  }

  const wasRecommended = previousRecommendedIds.includes(product.productId);
  const isPreviousMismatch = wasRecommended && conflictReasons.length > 0 && !isSafetyConflict;

  if (isSafetyConflict || product.alreadyPurchased || conflictReasons.length > 0) {
    return {
      product,
      bucket: "excluded",
      reasons: [],
      conflictReasons,
      isPinned,
      isSafetyConflict,
      isPreviousMismatch,
    };
  }

  if (unknownReasons.length > 0) {
    return {
      product,
      bucket: "needs_check",
      reasons: unknownReasons,
      conflictReasons: [],
      isPinned,
      isSafetyConflict: false,
      isPreviousMismatch: false,
    };
  }

  reasons.push(product.sizeReason);
  const likeConds = activeConditions.filter((cond) => cond.kind === "like_trait");
  for (const like of likeConds) {
    if (matchesTag(product, like.value)) {
      reasons.push(`선호 반영: ${like.value}`);
    }
  }

  const situationConds = activeConditions.filter((cond) => cond.kind === "situation");
  for (const situation of situationConds) {
    if (matchesTag(product, situation.value)) {
      reasons.push(`상황 반영: ${situation.label}`);
    }
  }

  for (const pref of pet?.preferences.like ?? []) {
    if (matchesTag(product, pref)) {
      reasons.push(`프로필 선호 반영: ${pref}`);
    }
  }

  return {
    product,
    bucket: "recommended",
    reasons,
    conflictReasons: [],
    isPinned,
    isSafetyConflict: false,
    isPreviousMismatch: false,
  };
}

// 3값 판정(추천 / 확인 필요 / 제외)을 코드가 독점 계산. 모름·미확인을 추천으로 승격하지 않음.
export function evaluateCatalog(params: {
  catalog: CatalogProduct[];
  pet: DogProfile | null;
  activeConditions: ActiveCondition[];
  categoryTab: ProductCategory;
  pinnedIds: string[];
  previousRecommendedIds: string[];
  dismissedMismatchIds: string[];
  scenarioId: ScenarioId;
}): RecommendationEvaluationResult {
  const overlaidCatalog = applyScenarioOverlay(params.catalog, params.scenarioId);
  const excludedAllergens = getAllergensToExclude(params.pet, params.activeConditions);

  const recommended: EvaluatedProduct[] = [];
  const needsCheck: EvaluatedProduct[] = [];
  const excluded: EvaluatedProduct[] = [];
  const pinnedItems: EvaluatedProduct[] = [];
  const previousMismatches: EvaluatedProduct[] = [];

  for (const product of overlaidCatalog) {
    const evaluated = evaluateSingleProduct(
      product,
      params.pet,
      params.activeConditions,
      params.categoryTab,
      excludedAllergens,
      params.pinnedIds,
      params.previousRecommendedIds,
    );
    if (!evaluated) {
      continue;
    }

    if (evaluated.isPinned) {
      pinnedItems.push(evaluated);
    }

    const categoryCond = params.activeConditions.find((cond) => cond.kind === "category");
    const matchesCurrentView =
      params.categoryTab === "all"
        ? !categoryCond || product.category === categoryCond.value
        : product.category === params.categoryTab;
    if (!matchesCurrentView) {
      continue;
    }

    if (
      evaluated.isPreviousMismatch &&
      !params.dismissedMismatchIds.includes(product.productId)
    ) {
      previousMismatches.push(evaluated);
    }

    if (evaluated.bucket === "recommended") {
      recommended.push(evaluated);
    } else if (evaluated.bucket === "needs_check") {
      needsCheck.push(evaluated);
    } else {
      excluded.push(evaluated);
    }
  }

  const blockedByConditionIds =
    recommended.length === 0
      ? params.activeConditions
          .filter((cond) => cond.priority === "required" || cond.kind === "dislike_fit")
          .map((cond) => cond.id)
      : [];

  return {
    recommended,
    needsCheck,
    excluded,
    pinnedItems,
    previousMismatches,
    blockedByConditionIds,
  };
}
