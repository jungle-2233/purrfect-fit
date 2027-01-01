import { apiRequest } from "@/lib/apiClient";
import type { Detail } from "./detail";
import type { Place } from "./places";

export function fetchDetail(placeId: string, signal: AbortSignal) {
  return apiRequest<Detail>("/api/places/" + encodeURIComponent(placeId), {
    signal, skipRefresh: true, cache: "no-store",
  });
}

export function fetchNearbyPlaces(path: string, signal: AbortSignal) {
  return apiRequest<(Place & { isDemo: boolean; trialAvailable: boolean })[]>(path, { signal, skipRefresh: true, cache: "no-store" });
}
