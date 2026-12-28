import { apiRequest } from "@/lib/apiClient";
import type { HomeRecommendationFeed, ProductSizeVerdict, ProductSnackVerdict } from "./types";

export function fetchSizeVerdict(petId: string, productId: string) {
  return apiRequest<ProductSizeVerdict>(`/api/pets/${petId}/size-verdicts/${encodeURIComponent(productId)}`, { cache: "no-store" });
}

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
