import { apiRequest } from "@/lib/apiClient";
import type { Place } from "./places";

export function fetchNearbyPlaces(path: string, signal: AbortSignal) {
  return apiRequest<Place[]>(path, { signal, skipRefresh: true, cache: "no-store" });
}
