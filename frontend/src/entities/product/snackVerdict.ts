import { apiRequest } from "@/lib/apiClient";

/** 간식 판정 API의 응답. 기준은 docs/data-format/verdict.md에 있다. */
export type SnackVerdict = "safe" | "has" | "unknown";
export type SnackReason = "pet_allergy_unknown" | "no_ingredients" | "unlisted_allergy" | "unread_ingredient" | "egg_with_chicken";
export type ProductSnackVerdict = {
  verdict: SnackVerdict;
  reason: SnackReason | null; // unknown일 때만 있다
  allergens: string[]; // has일 때 들어 있는 아이의 알레르기
  ingredients: { rawName: string; verdict: SnackVerdict }[]; // 상품에 적힌 순서가 아니다
};
/** 상품 ID마다 판정 결과. 못 불러온 상품은 "failed"다. */
export type SnackVerdicts = Record<string, ProductSnackVerdict | "failed">;

export function fetchSnackVerdict(petId: string, productId: string) {
  return apiRequest<ProductSnackVerdict>(`/api/pets/${petId}/snack-verdicts/${encodeURIComponent(productId)}`, { cache: "no-store" });
}
