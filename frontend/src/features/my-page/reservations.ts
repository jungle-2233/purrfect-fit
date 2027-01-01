import { apiRequest } from "@/lib/apiClient";

export type ReservationSummary = {
  reservationId: string;
  placeName: string;
  serviceName: string;
  serviceType: "grooming" | "hotel" | "hospital";
  petName: string;
  status: "pending" | "confirmed" | "rejected" | "canceled" | "completed" | "no_show";
  bookingMode: "auto" | "manual";
  startAt: string;
  endAt: string;
  totalPrice: number;
  createdAt: string;
  approvalExpiresAt: string | null;
  canCancel: boolean;
  isTrial: boolean;
};

export type ReservationHistory = ReservationSummary & {
  quoteSnapshot: {
    isTrial?: boolean;
    basePrice: number | null;
    durationMinutes: number | null;
    nights: number | null;
    options: { optionId: string; name: string; amount: number }[];
    onSiteFeeNotes: string[];
    requirements: string[];
    cancelPolicy: string | null;
    requirementsAccepted: boolean;
    cancelPolicyAccepted: boolean;
  };
  requestNote: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  canceledAt: string | null;
  canceledBy: "user" | "seller" | "system" | null;
};

const base = "/api/reservations";
const dateTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short",
});

export const statusLabel: Record<ReservationSummary["status"], string> = {
  pending: "승인 대기", confirmed: "예약 확정", rejected: "예약 거절",
  canceled: "예약 취소", completed: "이용 완료", no_show: "미방문",
};

export const serviceLabel = { grooming: "미용", hotel: "호텔", hospital: "진료 예약" };
export const canceledByLabel = { user: "보호자", seller: "판매자", system: "자동 취소" };

export function reservationTime(value: string) {
  return dateTime.format(new Date(value));
}

export function reservationPeriod(reservation: ReservationSummary) {
  return dateTime.formatRange(new Date(reservation.startAt), new Date(reservation.endAt));
}

export function reservationPrice(price: number) {
  return `${price.toLocaleString("ko-KR")}원`;
}

export function fetchReservations(signal: AbortSignal) {
  return apiRequest<ReservationSummary[]>(base, { signal, cache: "no-store" });
}

export function fetchReservation(reservationId: string, signal: AbortSignal) {
  return apiRequest<ReservationHistory>(`${base}/${encodeURIComponent(reservationId)}`, {
    signal, cache: "no-store",
  });
}

export function cancelReservation(reservationId: string) {
  return apiRequest<ReservationHistory>(`${base}/${encodeURIComponent(reservationId)}/cancel`, { method: "PATCH" });
}
