import { apiRequest } from "@/lib/apiClient";
import type { Detail } from "./detail";
import { type Category, type Place, type Point } from "./places";

export function fetchDetail(placeId: string, signal: AbortSignal) {
  return apiRequest<Detail>("/api/places/" + encodeURIComponent(placeId), {
    signal, skipRefresh: true, cache: "no-store",
  });
}

export function fetchNearbyPlaces({ latitude, longitude }: Point, category: Category, signal: AbortSignal) {
  const query = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) });
  const path = category === "hospital" ? "/api/hospitals" : "/api/places";
  if (category !== "all" && category !== "hospital") query.set("category", category);
  return apiRequest<Place[]>(path + "?" + query, { signal, skipRefresh: true, cache: "no-store" });
}
