"use client";

import Link from "next/link";
import { TrialReservationNotice } from "./TrialReservationNotice";
import { useReservationHistory } from "../hooks/useReservationHistory";
import { fetchReservations, reservationPeriod, reservationPrice, serviceLabel, statusLabel } from "../reservations";
import { MyPageFrame } from "./MyPageFrame";
import { reservationCard, ReservationLoadState } from "./ReservationLoadState";

export function ReservationList() {
  const { data, error, retry } = useReservationHistory(fetchReservations);

  return (
    <MyPageFrame title="예약 내역">
      {!data ? <ReservationLoadState error={error} returnTo="/my-page/reservations" onRetry={retry} /> :
        data.length === 0 ? (
          <div className={reservationCard}>
            <p>아직 예약 내역이 없어요.</p>
            <Link href="/nearby" className="mt-3 inline-block font-bold text-(--brand) underline">내 주변 업체 보기</Link>
          </div>
        ) : (
          <ul className="grid gap-3">
            {data.map((reservation) => (
              <li key={reservation.reservationId}>
                <Link href={`/my-page/reservations/${reservation.reservationId}`}
                  className={reservationCard + " block hover:border-(--brand)"}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-(--chip) px-3 py-1 text-xs font-bold text-(--brand)">{serviceLabel[reservation.serviceType]}</span>
                    <span className="text-sm font-bold text-(--brand)">{statusLabel[reservation.status]}</span>
                  </div>
                  <h2 className="mt-3 text-lg font-bold">{reservation.placeName}</h2>
                    {reservation.isTrial && <TrialReservationNotice />}
                  <p className="mt-1 text-sm">{reservation.serviceName} · {reservation.petName}</p>
                  <p className="mt-2 text-sm text-(--sub)">{reservationPeriod(reservation)}</p>
                  <div className="mt-3 flex flex-wrap justify-between gap-2 text-sm font-bold">
                    <span>{reservation.serviceType === "hospital" ? "진료 후 결정" : (reservation.isTrial ? "예시 요금 " : "") + reservationPrice(reservation.totalPrice)}</span>
                    <span className="text-(--brand)">예약 상세 →</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </MyPageFrame>
  );
}
