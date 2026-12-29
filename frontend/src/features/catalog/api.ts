import { apiRequest } from "@/lib/apiClient";
import type { HomeRecommendationFeed } from "./types";

export function fetchHomeRecommendations(petId: string, signal: AbortSignal) {
  const query = new URLSearchParams({ petId, surface: "home" });
  return apiRequest<HomeRecommendationFeed>(`/api/recommendations/feed?${query}`, {
    cache: "no-store",
    signal,
  });
}
