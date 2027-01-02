import { useEffect, useState } from "react";
import { VisitRecordView } from "@/components/VisitRecordView";
import { RECORD_TITLES } from "@/entities/visit-record/types";
import { fetchSellerRecord } from "../../recordApi";
import type { SellerReservation } from "../../reservationTypes";
import { plainButton } from "../place/fields";

type Props = { reservation: SellerReservation; onWrite: () => void };

/** 예약 상세에서 보낸 기록을 보거나, 아직 쓰지 않은 기록을 쓴다. */
export function RecordSection({ reservation: { reservationId, serviceType }, onWrite }: Props) {
  const [loaded, setLoaded] = useState<Awaited<ReturnType<typeof fetchSellerRecord>> | "failed">();

  useEffect(() => {
    let active = true;
    fetchSellerRecord(reservationId)
      .then((next) => { if (active) setLoaded(next); })
      .catch(() => { if (active) setLoaded("failed"); });
    return () => { active = false; };
  }, [reservationId]);

  if (!loaded) return null;
  if (loaded === "failed") return <p role="alert" className="font-bold text-(--danger)">기록을 불러오지 못했어요. 닫았다가 다시 열어 주세요.</p>;
  if (loaded.record) {
    return (
      <section className="grid gap-2 rounded-xl border border-(--line) p-3.5">
        <h3 className="text-xs text-(--sub)">보낸 {RECORD_TITLES[serviceType]}</h3>
        <VisitRecordView record={loaded.record} />
      </section>
    );
  }
  return loaded.canWrite && <button type="button" onClick={onWrite} className={plainButton}>{RECORD_TITLES[serviceType]} 남기기</button>;
}
