import type { VisitRecord } from "@/entities/visit-record/types";
import { apiRequest } from "@/lib/apiClient";

const recordPath = (reservationId: string) => `/api/reservations/${encodeURIComponent(reservationId)}/record`;

/** 가게가 남긴 기록. 없으면 null. */
export function fetchVisitRecord(reservationId: string, signal: AbortSignal): Promise<(VisitRecord & { placePhone: string | null }) | null> {
  return apiRequest(recordPath(reservationId), { cache: "no-store", signal });
}

/** 기록과 사진을 모두 지운다. */
export const deleteVisitRecord = (reservationId: string) => apiRequest<void>(recordPath(reservationId), { method: "DELETE" });
