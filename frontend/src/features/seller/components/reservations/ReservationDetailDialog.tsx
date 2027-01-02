"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { petFacts } from "../../petFacts";
import type { SellerReservation, SellerReservationDetail } from "../../reservationTypes";
import { dayOf, deadlineText, priceText, stayText, timeText, dayText, waitingOf } from "../../reservations";
import { fetchSellerReservation } from "../../reservationsApi";
import { RecordSection } from "./RecordSection";
import { useReservations } from "./ReservationContext";
import { ActionNotice, ReservationActions, ReservationBadge } from "./ReservationParts";

export function ReservationDetailDialog({ reservation, onClose }: { reservation: SellerReservation; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { now, writeRecord } = useReservations();
  const { reservationId, petName, serviceName, status, createdAt, approvalExpiresAt } = reservation;
  const [detail, setDetail] = useState<SellerReservationDetail | "failed">();
  const isWaiting = waitingOf([reservation], now).length > 0;

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  // 열어 둔 사이에 상태가 바뀌면 이유까지 다시 불러온다
  useEffect(() => {
    let active = true;
    fetchSellerReservation(reservationId)
      .then((next) => { if (active) setDetail(next); })
      .catch(() => { if (active) setDetail("failed"); });
    return () => { active = false; };
  }, [reservationId, status]);

  return (
    <dialog ref={ref} aria-labelledby={title} onClose={onClose}
      className="m-auto max-h-[92dvh] w-[min(520px,94vw)] overflow-y-auto rounded-[20px] bg-white p-6 text-foreground shadow-2xl backdrop:bg-foreground/40">
      <div className="flex items-center justify-between gap-2 border-b-2 border-(--brand) pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={title} className="text-lg font-bold">{petName} · {serviceName}</h2>
          <ReservationBadge reservation={reservation} />
        </div>
        <button type="button" aria-label="예약 상세 닫기" onClick={() => ref.current?.close()} className="size-9 shrink-0 cursor-pointer rounded-full text-xl hover:bg-(--field)">✕</button>
      </div>

      <div className="mt-4 grid gap-3 text-sm">
        {isWaiting && <p className="text-xs font-bold text-warn">{deadlineText(approvalExpiresAt!, now).text}</p>}
        <Box title="이용 시간">
          <p>{stayText(reservation)}</p>
          <p className="text-xs text-(--sub)">{dayText(dayOf(createdAt))} {timeText(createdAt)}에 신청했어요</p>
        </Box>
        {!detail && <p role="status" className="py-6 text-center text-(--sub)">자세한 내용을 불러오는 중이에요.</p>}
        {detail === "failed" && <p role="alert" className="font-bold text-(--danger)">자세한 내용을 불러오지 못했어요. 닫았다가 다시 열어 주세요.</p>}
        {detail && detail !== "failed" && <DetailBody detail={detail} today={dayOf(now)} />}
        {status === "completed" && <RecordSection reservation={reservation} onWrite={() => { ref.current?.close(); writeRecord(reservation); }} />}
        <ActionNotice id="reservation-detail-error" />
        <div className="flex justify-end gap-2 empty:hidden">
          <ReservationActions reservation={reservation} onDone={() => ref.current?.close()} />
        </div>
      </div>
    </dialog>
  );
}

function DetailBody({ detail, today }: { detail: SellerReservationDetail; today: string }) {
  const { basePrice, nights, options, onSiteFeeNotes } = detail.quoteSnapshot;
  const endReason = reasonOf(detail);
  return (
    <>
      {endReason && <Box title={endReason.title}><p className="whitespace-pre-line">{endReason.text}</p></Box>}
      <Box title={`${detail.petName} 정보`}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
          {petFacts(detail, today).map(({ label, value }) => (
            <div key={label} className="flex gap-2"><dt className="shrink-0 text-(--sub)">{label}</dt><dd className="font-bold">{value}</dd></div>
          ))}
        </dl>
      </Box>
      <Box title="보호자 요청사항"><p className="whitespace-pre-line">{detail.requestNote || "없어요."}</p></Box>
      <Box title="금액">
        {basePrice !== null && <Price label={nights ? `기본 요금 (${nights}박)` : "기본 요금"} value={basePrice} />}
        {options.map(({ optionId, name, amount }) => <Price key={optionId} label={`추가: ${name}`} value={amount} />)}
        <div className="mt-1 border-t border-(--line) pt-1.5 font-bold"><Price label="합계" value={detail.totalPrice} /></div>
        {onSiteFeeNotes.map((note) => <p key={note} className="text-xs text-(--sub)">{note}</p>)}
      </Box>
    </>
  );
}

function reasonOf({ status, rejectionReason, canceledBy, cancellationReason }: SellerReservationDetail) {
  if (status === "rejected") return { title: "거절한 이유", text: rejectionReason ?? "" };
  if (status !== "canceled") return null;
  if (canceledBy === "system") return { title: "취소", text: "수락 기한이 지나 자동으로 취소됐어요." };
  if (canceledBy === "user") return { title: "취소", text: "보호자가 취소했어요." };
  return { title: "취소한 이유", text: cancellationReason ?? "" };
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-1 rounded-xl border border-(--line) bg-(--field) p-3.5">
      <h3 className="text-xs text-(--sub)">{title}</h3>
      {children}
    </section>
  );
}

function Price({ label, value }: { label: string; value: number }) {
  return <p className="flex justify-between gap-3"><span>{label}</span><span>{priceText(value)}</span></p>;
}
