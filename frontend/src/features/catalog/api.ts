import { apiRequest } from "@/lib/apiClient";
import type { HomeRecommendationFeed, ProductReviews, ProductSnackVerdict, ReviewSummary } from "./types";

export function fetchSnackVerdict(petId: string, productId: string) {
  return apiRequest<ProductSnackVerdict>(`/api/pets/${petId}/snack-verdicts/${encodeURIComponent(productId)}`, { cache: "no-store" });
}

export function fetchHomeRecommendations(petId: string, signal: AbortSignal) {
  const query = new URLSearchParams({ petId, surface: "home" });
  return apiRequest<HomeRecommendationFeed>(`/api/recommendations/feed?${query}`, {
    cache: "no-store",
    signal,
  });
}

// shortcut: 최근 100개까지만 받는다. 후기가 그보다 많아지면 더 보기를 만든다.
/** petId를 주면 그 아이와 몸무게, 가슴둘레가 가까운 후기부터 온다. 이때는 로그인해 있어야 한다. */
export function fetchProductReviews(productId: string, petId: string | null) {
  const query = new URLSearchParams({ limit: "100", ...(petId && { petId }) });
  return apiRequest<ProductReviews>(`/api/products/${encodeURIComponent(productId)}/reviews?${query}`, { cache: "no-store", skipRefresh: petId === null });
}

export function fetchReviewSummary(productId: string, petId: string) {
  const query = new URLSearchParams({ petId });
  return apiRequest<ReviewSummary>(`/api/products/${encodeURIComponent(productId)}/review-summary?${query}`, { cache: "no-store" });
}

/** 요약 글이 없으면 서버가 AI로 만들어 저장한다. 몇 초에서 길게는 1분쯤 걸린다. */
export function createReviewSummary(productId: string, petId: string) {
  const query = new URLSearchParams({ petId });
  return apiRequest<ReviewSummary>(`/api/products/${encodeURIComponent(productId)}/review-summary?${query}`, { method: "POST" });
}
