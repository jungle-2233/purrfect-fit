import type { Recommendation } from "@/entities/product/recommendation";

type Now = {
  isLoading: boolean;
  petId: string | null;
  recommendedSizeId: string | null;
  /** 추천받은 사이즈가 지금 판정으로도 맞는지 */
  stillFits: boolean;
};

/**
 * 상품 상세를 열었을 때 골라 둘 사이즈.
 * 추천에서 왔는데 그 추천을 지금 믿을 수 없으면 골라 두지 않고 이유를 알린다.
 */
export function startSize(recommendation: Recommendation | undefined, now: Now): { sizeId: string | null; notice?: string } {
  if (now.isLoading) return { sizeId: null };
  if (!recommendation || (!recommendation.sizeId && !recommendation.needsCheck)) return { sizeId: now.recommendedSizeId };
  if (recommendation.petId !== now.petId) {
    return { sizeId: null, notice: "추천받은 반려견을 확인하지 못했어요. 옵션을 고르기 전에 확인해 주세요." };
  }
  if (recommendation.needsCheck) {
    return { sizeId: null, notice: `펫 에이전트에서 확인이 필요했던 항목: ${recommendation.checkAction || "상품 치수와 옵션을 확인해 주세요."}` };
  }
  return now.stillFits
    ? { sizeId: recommendation.sizeId ?? null }
    : { sizeId: null, notice: "추천받은 사이즈가 지금도 맞는지 확인할 수 없어요. 최신 판정을 봐 주세요." };
}
