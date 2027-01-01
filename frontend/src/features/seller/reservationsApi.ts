import { apiRequest } from "@/lib/apiClient";
import type { ReservationAction, SellerReservation, SellerReservationDetail } from "./reservationTypes";

const RESERVATIONS = "/api/seller/reservations";

/** 서버가 한 번에 주는 가장 많은 수 */
export const RESERVATION_LIMIT = 200;

// shortcut: 최근 신청 200건만 불러와 화면에서 날짜별로 나눈다. 날짜별 조회 API가 생기면 바꾼다
export function fetchSellerReservations(): Promise<SellerReservation[]> {
  return apiRequest(`${RESERVATIONS}?limit=${RESERVATION_LIMIT}`, { cache: "no-store" });
}

export function fetchSellerReservation(reservationId: string): Promise<SellerReservationDetail> {
  return apiRequest(`${RESERVATIONS}/${reservationId}`, { cache: "no-store" });
}

/** reason은 거절하거나 취소할 때만 보낸다. */
export function updateReservationStatus(reservationId: string, status: ReservationAction, reason?: string): Promise<void> {
  return apiRequest(`${RESERVATIONS}/${reservationId}/status`, {
    method: "PATCH",
    body: {
      status,
      ...(status === "rejected" && { rejectionReason: reason }),
      ...(status === "canceled" && { cancellationReason: reason }),
    },
  });
}
