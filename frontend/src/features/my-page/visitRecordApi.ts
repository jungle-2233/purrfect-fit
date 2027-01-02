import type { VisitRecord } from "@/entities/visit-record/types";
import { apiRequest } from "@/lib/apiClient";

const recordPath = (reservationId: string) => `/api/reservations/${encodeURIComponent(reservationId)}/record`;

/** 가게가 남긴 기록. 없으면 null. */
export function fetchVisitRecord(reservationId: string, signal: AbortSignal): Promise<(VisitRecord & { placePhone: string | null }) | null> {
  return apiRequest(recordPath(reservationId), { cache: "no-store", signal });
}

/** 화면에서 본 기록과 사진을 모두 지운다. 그사이 새 기록으로 바뀌었으면 409다. */
export const deleteVisitRecord = ({ reservationId, recordId }: VisitRecord) =>
  apiRequest<void>(`${recordPath(reservationId)}?recordId=${encodeURIComponent(recordId)}`, { method: "DELETE" });
