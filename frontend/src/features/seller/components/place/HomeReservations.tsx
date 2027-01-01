import Link from "next/link";
import { Card } from "@/components/Card";
import { dayOf, scheduleOf, slotText, waitingOf } from "../../reservations";
import { useReservations } from "../reservations/ReservationContext";
import { ReservationBadge } from "../reservations/ReservationParts";
import { plainButton } from "./fields";

/** 가게 홈에서 보는 답할 신청 수와 오늘 예약. 처리는 예약 화면에서 한다. */
export function HomeReservations({ isOpen }: { isOpen: boolean }) {
  const { reservations, now } = useReservations();
  // 공개하기 전에는 할 일만 보여 주되, 비공개로 바꾼 가게는 받아 둔 예약을 계속 본다
  if (!reservations || (!isOpen && reservations.length === 0)) return null;
  const today = dayOf(now);
  const waiting = waitingOf(reservations, now).length;
  const { active } = scheduleOf(reservations, today);

  return (
    <div className="mb-3">
      <Card title={`오늘 예약 ${active.length}건`}>
        {waiting > 0 && <p className="mb-2 rounded-xl bg-warn-soft px-4 py-2.5 text-sm font-bold text-warn">답을 기다리는 신청이 {waiting}건 있어요</p>}
        {active.length === 0 && <p className="text-sm text-(--sub)">오늘은 예약이 없어요.</p>}
        <ul className="grid divide-y divide-(--line) text-sm">
          {active.map((one) => (
            <li key={one.reservationId} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className="w-28 shrink-0 text-xs text-(--sub)">{slotText(one, today)}</span>
              <span className="flex-1 font-bold">{one.petName} · {one.serviceName}</span>
              <ReservationBadge reservation={one} />
            </li>
          ))}
        </ul>
        <div className="mt-3"><Link href="/seller/reservations" className={plainButton}>예약 관리로 가기</Link></div>
      </Card>
    </div>
  );
}
