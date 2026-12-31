import { apiRequest } from "@/lib/apiClient";

export type FavoritePlace = {
  placeId: string;
  name: string;
  address: string;
  categories: ("grooming" | "hotel" | "hospital")[];
};

const path = "/api/me/place-favorites";

export function fetchFavorites(signal: AbortSignal) {
  return apiRequest<FavoritePlace[]>(path, { signal, cache: "no-store" });
}

export function setFavorite(placeId: string, liked: boolean) {
  return apiRequest<void>(path + "/" + encodeURIComponent(placeId), {
    method: liked ? "PUT" : "DELETE",
  });
}
