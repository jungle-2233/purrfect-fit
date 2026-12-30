import { apiRequest } from "@/lib/apiClient";
import type {
  Availability,
  AvailabilityInput,
  PlaceUpdate,
  PricePhotoRead,
  SellerPlace,
  ServiceInput,
  ServiceType,
} from "./placeTypes";

const PLACES = "/api/seller/places";

/** 첫 버전에서는 계정 하나에 가게 하나다. 없으면 null. */
export async function fetchMyPlace(): Promise<SellerPlace | null> {
  const places = await apiRequest<SellerPlace[]>(PLACES, { cache: "no-store" });
  return places[0] ?? null;
}

export function createPlace(name: string, categories: ServiceType[]): Promise<SellerPlace> {
  return apiRequest(PLACES, { method: "POST", body: { name, categories } });
}

export function updatePlace(placeId: string, body: Partial<PlaceUpdate>): Promise<SellerPlace> {
  return apiRequest(`${PLACES}/${placeId}`, { method: "PATCH", body });
}

export function setPlacePublic(placeId: string, isPublic: boolean): Promise<SellerPlace> {
  return apiRequest(`${PLACES}/${placeId}/${isPublic ? "publish" : "unpublish"}`, { method: "POST" });
}

/** 공개하기 전에 확인해 볼 점 */
export async function reviewPlace(placeId: string): Promise<string[]> {
  const { suggestions } = await apiRequest<{ suggestions: string[] }>(`${PLACES}/${placeId}/review`, { method: "POST" });
  return suggestions;
}

/** 요금표 사진을 초안으로 바꾼다. 서버는 사진도 초안도 저장하지 않는다. */
export function readPricePhoto(placeId: string, photo: File, signal: AbortSignal): Promise<PricePhotoRead> {
  const body = new FormData();
  body.append("file", photo);
  return apiRequest(`${PLACES}/${placeId}/price-photo`, { method: "POST", body, signal });
}

export function saveService(placeId: string, serviceId: string | null, body: ServiceInput): Promise<SellerPlace> {
  const path = `${PLACES}/${placeId}/services`;
  return serviceId
    ? apiRequest(`${path}/${serviceId}`, { method: "PUT", body })
    : apiRequest(path, { method: "POST", body });
}

export function fetchAvailability(placeId: string): Promise<Availability[]> {
  return apiRequest(`${PLACES}/${placeId}/availability`, { cache: "no-store" });
}

export function addAvailability(placeId: string, body: AvailabilityInput): Promise<Availability> {
  return apiRequest(`${PLACES}/${placeId}/availability`, { method: "POST", body });
}

export function deleteAvailability(placeId: string, availabilityId: string): Promise<void> {
  return apiRequest(`${PLACES}/${placeId}/availability/${availabilityId}`, { method: "DELETE" });
}
