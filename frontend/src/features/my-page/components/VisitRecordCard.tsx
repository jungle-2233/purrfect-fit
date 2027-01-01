"use client";

import { useCallback, useState } from "react";
import { ProductLoadError } from "@/components/ProductLoadError";
import { useConfirm } from "@/components/useConfirm";
import { VisitRecordView } from "@/components/VisitRecordView";
import { RECORD_TITLES } from "@/entities/visit-record/types";
import { useReservationHistory } from "../hooks/useReservationHistory";
import { deleteVisitRecord, fetchVisitRecord } from "../visitRecordApi";
import { reservationCard } from "./ReservationLoadState";

/** 가게가 남긴 기록. 쓰지 않은 가게가 잘못한 것처럼 보이지 않게, 없으면 아무것도 보여 주지 않는다. */
export function VisitRecordCard({ reservationId }: { reservationId: string }) {
  const load = useCallback((signal: AbortSignal) => fetchVisitRecord(reservationId, signal), [reservationId]);
  const { data: record, error, retry, setData } = useReservationHistory(load, reservationId);
  const { confirm, dialog } = useConfirm();
  const [isDeleting, setIsDeleting] = useState(false);
  const [isFailed, setIsFailed] = useState(false);

  async function remove() {
    if (!(await confirm("기록을 지울까요?", "지우기", { detail: "사진과 글이 모두 지워지고 되돌릴 수 없어요.", isDanger: true }))) return;
    setIsDeleting(true);
    setIsFailed(false);
    try {
      await deleteVisitRecord(reservationId);
      setData(null);
    } catch {
      setIsFailed(true);
    } finally {
      setIsDeleting(false);
    }
  }

  if (error) return <ProductLoadError message="가게가 남긴 기록을 불러오지 못했어요." retry={retry} />;
  if (!record) return null;
  return (
    <section className={reservationCard}>
      <h2 className="mb-4 text-lg font-bold">{RECORD_TITLES[record.serviceType]}</h2>
      <VisitRecordView record={record} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-(--line) pt-4 text-sm">
        {record.placePhone ? <a href={`tel:${record.placePhone}`} className="font-bold text-(--brand) underline underline-offset-4">가게에 전화하기 {record.placePhone}</a> : <span />}
        <button type="button" disabled={isDeleting} onClick={() => void remove()} className="min-h-9 cursor-pointer rounded-lg px-2 text-(--sub) hover:text-danger disabled:opacity-60">{isDeleting ? "지우는 중" : "기록 지우기"}</button>
      </div>
      {isFailed && <p role="alert" className="mt-2 text-sm text-danger">기록을 지우지 못했어요. 잠시 후 다시 시도해 주세요.</p>}
      {dialog}
    </section>
  );
}
