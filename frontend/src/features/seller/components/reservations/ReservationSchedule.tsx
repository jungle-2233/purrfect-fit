"use client";

import { useState } from "react";
import type { SellerReservation } from "../../reservationTypes";
import { addDays, dayOf, dayText, isOverdue, scheduleOf, slotText, weekOf } from "../../reservations";
import { WEEKDAYS } from "../../placeHours";
import { plainButton } from "../place/fields";
import { ReservationActions, ReservationBadge, ReservationName } from "./ReservationParts";

type Props = { reservations: SellerReservation[]; now: number; onOpen: (reservationId: string) => void };

/** 날짜를 골라 하루 일정을 본다. */
export function ReservationSchedule({ reservations, now, onOpen }: Props) {
  const today = dayOf(now);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today; // 고르지 않았으면 자정이 지나도 오늘을 본다
  const { active, canceled } = scheduleOf(reservations, day);

  return (
    <section aria-label="일정" className="rounded-2xl border border-(--line) bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold">일정</h2>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => setPicked(addDays(day, -7))} className={plainButton}>이전 주</button>
          <button type="button" onClick={() => setPicked(null)} className={plainButton}>오늘</button>
          <button type="button" onClick={() => setPicked(addDays(day, 7))} className={plainButton}>다음 주</button>
        </div>
      </div>

      <div role="group" aria-label="날짜 고르기" className="mt-3 grid grid-cols-7 gap-1 sm:gap-1.5">
        {weekOf(day).map((one, index) => {
          const rows = scheduleOf(reservations, one).active;
          const isLate = rows.some((row) => isOverdue(row, now));
          return (
            <button
              key={one}
              type="button"
              aria-pressed={one === day}
              aria-current={one === today ? "date" : undefined}
              aria-label={`${dayText(one)} ${rows.length}건${isLate ? ", 처리할 예약 있음" : ""}`}
              onClick={() => setPicked(one)}
              className="grid cursor-pointer justify-items-center gap-0.5 rounded-xl border border-(--line) bg-(--field) py-2 text-xs text-(--sub) transition hover:border-(--brand) aria-[current=date]:border-(--brand) aria-pressed:bg-(--brand) aria-pressed:text-white"
            >
              <span>{WEEKDAYS[index]}</span>
              <span className="text-sm font-bold">{Number(one.slice(8))}</span>
              <span className={isLate ? "rounded-full bg-warn-soft px-1.5 font-bold text-warn" : ""}>{rows.length > 0 ? `${rows.length}건` : "-"}</span>
            </button>
          );
        })}
      </div>

      <h3 aria-live="polite" className="mt-5 text-sm font-bold">{dayText(day)} · {active.length}건</h3>
      {active.length + canceled.length === 0 && <p className="mt-2 text-sm text-(--sub)">예약이 없어요.</p>}
      <ul className="mt-1 grid divide-y divide-(--line)">
        {[...active, ...canceled].map((one) => (
          <li key={one.reservationId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <span className="w-28 shrink-0 text-xs text-(--sub)">{slotText(one, day)}</span>
            <span className="min-w-36 flex-1"><ReservationName reservation={one} onOpen={onOpen} /></span>
            <ReservationBadge reservation={one} />
            {/* 확정한 예약의 취소는 잘못 누르지 않게 상세에서만 한다 */}
            {one.status === "confirmed" && now >= Date.parse(one.startAt) && <div className="flex gap-2"><ReservationActions reservation={one} /></div>}
          </li>
        ))}
      </ul>
    </section>
  );
}
