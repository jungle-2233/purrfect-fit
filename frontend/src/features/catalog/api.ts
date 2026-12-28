import { apiRequest } from "@/lib/apiClient";
import type { HomeRecommendationFeed, ProductReviews, ProductSnackVerdict } from "./types";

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
export function fetchProductReviews(productId: string) {
  return apiRequest<ProductReviews>(`/api/products/${encodeURIComponent(productId)}/reviews?limit=100`, { cache: "no-store", skipRefresh: true });
}
