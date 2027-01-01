"use client";

import { useState } from "react";
import { Card, Note } from "@/components/Card";
import type { SellerReservation } from "../../reservationTypes";
import { deadlineText, priceText, stayText, waitingOf } from "../../reservations";
import { RESERVATION_LIMIT } from "../../reservationsApi";
import { plainButton } from "../place/fields";
import { PlacePage } from "../place/PlacePage";
import { SellerStatusBadge } from "../SellerStatusBadge";
import { useReservations } from "./ReservationContext";
import { ReservationDetailDialog } from "./ReservationDetailDialog";
import { ActionNotice, ReservationActions, ReservationName } from "./ReservationParts";
import { ReservationSchedule } from "./ReservationSchedule";

export function ReservationsPage() {
  return (
    <PlacePage title="예약 관리" activeHref="/seller/reservations">
      {() => <Reservations />}
    </PlacePage>
  );
}

/** 답할 신청은 날짜와 상관없이 늘 위에, 그 아래에 날짜별 일정을 둔다. */
function Reservations() {
  const { reservations, now, isLoadFailed, reload, clearNotice } = useReservations();
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = reservations?.find(({ reservationId }) => reservationId === openId);

  function open(reservationId: string) {
    clearNotice(); // 다른 예약의 처리 결과가 상세에 보이지 않게 한다
    setOpenId(reservationId);
  }

  return (
    <div className="grid max-w-3xl gap-4">
      {isLoadFailed && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--line) bg-white p-5 text-sm">
          <p>{reservations ? "새 예약을 불러오지 못했어요. 지금 보이는 내용은 조금 전 것이에요." : "예약을 불러오지 못했어요."}</p>
          <button type="button" onClick={reload} className={plainButton}>다시 불러오기</button>
        </div>
      )}
      <ActionNotice id="reservation-error" />
      {!reservations && !isLoadFailed && <p role="status" className="py-10 text-center text-sm text-(--sub)">예약을 불러오는 중이에요.</p>}
      {reservations && (
        <>
          <WaitingRequests requests={waitingOf(reservations, now)} now={now} onOpen={open} />
          <ReservationSchedule reservations={reservations} now={now} onOpen={open} />
          {reservations.length >= RESERVATION_LIMIT && <Note>최근에 신청한 {RESERVATION_LIMIT}건까지만 보여요.</Note>}
        </>
      )}
      {opened && <ReservationDetailDialog key={opened.reservationId} reservation={opened} onClose={() => setOpenId(null)} />}
    </div>
  );
}

type RequestsProps = { requests: SellerReservation[]; now: number; onOpen: (reservationId: string) => void };

function WaitingRequests({ requests, now, onOpen }: RequestsProps) {
  return (
    <Card title={`답을 기다리는 신청 ${requests.length}`}>
      {requests.length === 0 && <p className="text-sm text-(--sub)">지금 답할 신청이 없어요.</p>}
      <ul className="grid divide-y divide-(--line)">
        {requests.map((one) => {
          const deadline = deadlineText(one.approvalExpiresAt!, now);
          return (
            <li key={one.reservationId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="grid justify-items-start gap-1.5">
                <ReservationName reservation={one} onOpen={onOpen} />
                <p className="text-xs text-(--sub)">{stayText(one)} · {priceText(one.totalPrice)}</p>
                <SellerStatusBadge tone={deadline.isSoon ? "warn" : "neutral"} label={deadline.text} />
              </div>
              <div className="flex gap-2"><ReservationActions reservation={one} /></div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
