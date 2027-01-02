"use client";

import { useCallback, useState } from "react";
import { ProductLoadError } from "@/components/ProductLoadError";
import { useConfirm } from "@/components/useConfirm";
import { VisitRecordView } from "@/components/VisitRecordView";
import { RECORD_TITLES, type VisitRecord } from "@/entities/visit-record/types";
import { ApiError } from "@/lib/apiClient";
import { useReservationHistory } from "../hooks/useReservationHistory";
import { deleteVisitRecord, fetchVisitRecord } from "../visitRecordApi";
import { reservationCard } from "./ReservationLoadState";

/** 가게가 남긴 기록. 쓰지 않은 가게가 잘못한 것처럼 보이지 않게, 없으면 아무것도 보여 주지 않는다. */
export function VisitRecordCard({ reservationId }: { reservationId: string }) {
  const load = useCallback((signal: AbortSignal) => fetchVisitRecord(reservationId, signal), [reservationId]);
  const { data: record, error, retry, setData } = useReservationHistory(load, reservationId);
  const { confirm, dialog } = useConfirm();
  const [isDeleting, setIsDeleting] = useState(false);
  const [failure, setFailure] = useState<string>();

  async function remove(shown: VisitRecord) {
    if (!(await confirm("기록을 지울까요?", "지우기", { detail: "사진과 글이 모두 지워지고 되돌릴 수 없어요.", isDanger: true }))) return;
    setIsDeleting(true);
    setFailure(undefined);
    try {
      await deleteVisitRecord(shown);
      setData(null);
    } catch (reason) {
      const isChanged = reason instanceof ApiError && [404, 409].includes(reason.status);
      if (isChanged) retry(); // 다른 화면에서 지웠거나 가게가 다시 보냈다
      setFailure(isChanged ? "그사이 기록이 바뀌어 다시 불러왔어요. 새 기록을 확인해 주세요." : "기록을 지우지 못했어요. 잠시 후 다시 시도해 주세요.");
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
        <button type="button" disabled={isDeleting} onClick={() => void remove(record)} className="min-h-9 cursor-pointer rounded-lg px-2 text-(--sub) hover:text-danger disabled:opacity-60">{isDeleting ? "지우는 중" : "기록 지우기"}</button>
      </div>
      {failure && <p role="alert" className="mt-2 text-sm text-danger">{failure}</p>}
      {dialog}
    </section>
  );
}
