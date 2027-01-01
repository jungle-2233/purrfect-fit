"use client";

import Link from "next/link";
import { TrialReservationNotice } from "./TrialReservationNotice";
import { useCallback } from "react";
import { useConfirm } from "@/components/useConfirm";
import { useCancelReservation, useReservationHistory } from "../hooks/useReservationHistory";
import {
  canceledByLabel, fetchReservation, reservationPeriod, reservationPrice, reservationTime,
  serviceLabel, statusLabel, type ReservationHistory,
} from "../reservations";
import { MyPageFrame } from "./MyPageFrame";
import { reservationCard, ReservationLoadState } from "./ReservationLoadState";

export function ReservationDetail({ reservationId, children }: { reservationId: string; children?: React.ReactNode }) {
  const load = useCallback((signal: AbortSignal) => fetchReservation(reservationId, signal), [reservationId]);
  const { data, error, retry, setData } = useReservationHistory(load, reservationId);
  const { confirm, dialog } = useConfirm();
  const { cancel, pending, error: cancelError } = useCancelReservation(reservationId, setData);

  async function confirmCancellation(reservation: ReservationHistory) {
    const withdraw = reservation.status === "pending";
    const agreed = await confirm(withdraw ? "예약 신청을 철회할까요?" : "예약을 취소할까요?",
      withdraw ? "신청 철회 확정" : "예약 취소 확정", {
        detail: `${reservation.placeName} · ${reservationPeriod(reservation)} · ${reservation.serviceType === "hospital" ? "진료 후 결정" : reservationPrice(reservation.totalPrice)}`,
        cancelLabel: "유지하기",
        isDanger: true,
      });
    if (agreed) await cancel();
  }

  return (
    <MyPageFrame title="예약 상세">
      <Link href="/my-page/reservations" className="justify-self-start py-2 text-sm font-bold text-(--brand)">← 예약 내역</Link>
      {data ? (
        <>
          <section className={reservationCard}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-(--chip) px-3 py-1 text-xs font-bold text-(--brand)">{serviceLabel[data.serviceType]}</span>
              <strong role="status" className="text-sm text-(--brand)">{statusLabel[data.status]}</strong>
            </div>
            <h2 className="mt-3 text-xl font-bold">{data.placeName}</h2>
            {data.isTrial && <TrialReservationNotice />}
            <dl className="mt-4 grid gap-2 text-sm">
              <Row label="예약 번호" value={data.reservationId} />
              <Row label="반려견" value={data.petName} />
              <Row label="서비스" value={data.serviceName} />
              <Row label="이용 일정" value={reservationPeriod(data)} />
              <Row label="예약 요금" value={data.serviceType === "hospital" ? "진료 후 결정" : reservationPrice(data.totalPrice)} />
              <Row label="확정 방식" value={data.bookingMode === "auto" ? "즉시 확정" : "판매자 승인 후 확정"} />
              {data.status === "pending" && data.approvalExpiresAt && <Row label="승인 기한" value={reservationTime(data.approvalExpiresAt)} />}
              {data.requestNote && <Row label="요청사항" value={data.requestNote} />}
              {data.rejectionReason && <Row label="거절 사유" value={data.rejectionReason} />}
              {data.canceledAt && <Row label="취소 시각" value={reservationTime(data.canceledAt)} />}
              {data.canceledBy && <Row label="취소 주체" value={canceledByLabel[data.canceledBy]} />}
              {data.cancellationReason && <Row label="취소 사유" value={data.canceledBy === "system" && data.cancellationReason === "approval_timeout" ? "승인 기한이 지나 자동 취소됐어요." : data.cancellationReason} />}
            </dl>
          </section>
          {data.status === "completed" && children}
          <QuoteHistory reservation={data} />
          {cancelError && <p role="alert" className={reservationCard + " text-sm text-danger"}>{cancelError}</p>}
          {data.canCancel && (
            <button type="button" disabled={pending} onClick={() => void confirmCancellation(data)}
              className="min-h-12 justify-self-start rounded-xl border border-danger px-4 text-sm font-bold text-danger disabled:opacity-60">
              {pending ? "취소 처리 중…" : data.status === "pending" ? "신청 철회" : "예약 취소"}
            </button>
          )}
          {dialog}
        </>
      ) : <ReservationLoadState error={error} returnTo={`/my-page/reservations/${reservationId}`} onRetry={retry} />}
    </MyPageFrame>
  );
}

function QuoteHistory({ reservation }: { reservation: ReservationHistory }) {
  const quote = reservation.quoteSnapshot;
  return (
    <section className={reservationCard + " grid gap-4 text-sm"}>
      <h2 className="text-lg font-bold">신청 당시 견적과 동의</h2>
      <dl className="grid gap-2">
        {reservation.serviceType !== "hospital" && quote.basePrice != null && <Row label="기본 요금" value={reservationPrice(quote.basePrice)} />}
        {quote.durationMinutes != null && <Row label={reservation.serviceType === "hospital" ? "진료 소요 시간" : "미용 소요 시간"} value={`${quote.durationMinutes}분`} />}
        {quote.nights != null && <Row label="숙박 기간" value={`${quote.nights}박`} />}
        {quote.options.map((option) => <Row key={option.optionId} label={option.name} value={reservationPrice(option.amount)} />)}
      </dl>
      {reservation.serviceType !== "hospital" && quote.onSiteFeeNotes.length > 0 && <div>
        <h3 className="font-bold">현장 확인 비용</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5">{quote.onSiteFeeNotes.map((note, i) => <li key={i}>{note}</li>)}</ul>
      </div>}
      <div>
        <h3 className="font-bold">이용 조건{quote.requirementsAccepted && " · 동의함"}</h3>
        {quote.requirements.length ? (
          <ul className="mt-2 list-disc space-y-1 whitespace-pre-line pl-5">{quote.requirements.map((text, i) => <li key={i}>{text}</li>)}</ul>
        ) : <p className="mt-2 text-(--sub)">등록된 이용 조건이 없었어요.</p>}
      </div>
      <div>
        <h3 className="font-bold">취소 규정{quote.cancelPolicyAccepted && " · 동의함"}</h3>
        <p className="mt-2 whitespace-pre-line">{quote.cancelPolicy ?? "등록된 취소 규정이 없었어요."}</p>
      </div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-4">
    <dt className="shrink-0 text-(--sub)">{label}</dt>
    <dd className="min-w-0 text-right font-semibold">{value}</dd>
  </div>;
}
