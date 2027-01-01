import { ErrorText } from "@/components/Card";
import type { ReservationAction, SellerReservation } from "../../reservationTypes";
import { actionsOf, statusOf } from "../../reservations";
import { plainButton, primaryButton } from "../place/fields";
import { SellerStatusBadge } from "../SellerStatusBadge";
import { useReservations } from "./ReservationContext";

const LABELS: Record<ReservationAction, string> = {
  confirmed: "수락", rejected: "거절", canceled: "예약 취소", completed: "이용 완료", no_show: "노쇼",
};

export function ReservationBadge({ reservation }: { reservation: SellerReservation }) {
  return <SellerStatusBadge {...statusOf(reservation, useReservations().now)} />;
}

/** 지금 할 수 있는 처리만 버튼으로 보여 준다. */
export function ReservationActions({ reservation, onDone }: { reservation: SellerReservation; onDone?: () => void }) {
  const { now, isSaving, act } = useReservations();
  return actionsOf(reservation, now).map((action) => (
    <button
      key={action}
      type="button"
      disabled={isSaving}
      aria-label={`${reservation.petName} ${LABELS[action]}`}
      onClick={async () => {
        if (await act(reservation, action)) onDone?.();
      }}
      className={action === "confirmed" || action === "completed" ? primaryButton : plainButton}
    >
      {LABELS[action]}
    </button>
  ));
}

/** 처리한 결과나 처리하지 못한 이유 */
export function ActionNotice({ id }: { id: string }) {
  const { message, error } = useReservations();
  return (
    <>
      <p role="status" className={message ? "rounded-xl bg-safe-soft px-4 py-2.5 text-sm font-bold text-safe" : "sr-only"}>{message}</p>
      <ErrorText id={id}>{error}</ErrorText>
    </>
  );
}

/** 누르면 상세가 열리는 이름 */
export function ReservationName({ reservation, onOpen }: { reservation: SellerReservation; onOpen: (reservationId: string) => void }) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={() => onOpen(reservation.reservationId)}
      className="cursor-pointer text-left text-sm font-bold underline decoration-(--line) decoration-2 underline-offset-4 hover:decoration-(--brand)">
      {reservation.petName} · {reservation.serviceName}
    </button>
  );
}
