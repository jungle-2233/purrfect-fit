import type { AllergyStatus } from "@/entities/pet/types";
import type { ServiceType } from "./placeTypes";

export type ReservationStatus = "pending" | "confirmed" | "rejected" | "canceled" | "completed" | "no_show";

/** 판매자가 바꿀 수 있는 상태 */
export type ReservationAction = Exclude<ReservationStatus, "pending">;

export interface SellerReservation {
  reservationId: string;
  serviceName: string;
  serviceType: ServiceType;
  petName: string;
  status: ReservationStatus;
  startAt: string;
  endAt: string;
  totalPrice: number;
  createdAt: string;
  /** 이때까지 답하지 않으면 자동으로 취소된다. 바로 확정된 예약은 null. */
  approvalExpiresAt: string | null;
}

export interface SellerReservationDetail extends SellerReservation {
  /** 신청할 때의 견적 */
  quoteSnapshot: {
    basePrice: number | null;
    nights: number | null;
    options: { optionId: string; name: string; amount: number }[];
    onSiteFeeNotes: string[];
  };
  requestNote: string | null;
  rejectionReason: string | null;
  canceledBy: "user" | "seller" | "system" | null;
  cancellationReason: string | null;
  breed: string | null;
  weightKg: number | null;
  allergyStatus: AllergyStatus;
  allergies: string[];
  gender: "male" | "female" | "unknown";
  birthDate: string | null;
  isBirthDateEstimated: boolean;
  neuterStatus: "neutered" | "intact" | "unknown";
}
