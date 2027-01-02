import { RECORD_CHECKS, type VisitRecord } from "@/entities/visit-record/types";
import { AssetImage } from "./AssetImage";

/** 기록의 내용. 보호자 화면과 사장님의 미리 보기가 같은 모양으로 보여 준다. */
export function VisitRecordView({ record }: { record: Omit<VisitRecord, "recordId" | "reservationId"> }) {
  const { serviceType, checks, memo, specialNote, imageUrls } = record;
  return (
    <div className="grid gap-4 text-sm">
      {specialNote && (
        <section className="rounded-xl bg-warn-soft p-4">
          <h3 className="font-bold text-warn">꼭 확인해 주세요</h3>
          <p className="mt-1.5 break-words whitespace-pre-line">{specialNote}</p>
          <p className="mt-2 text-xs text-(--sub)">가게가 적은 내용 그대로예요.</p>
        </section>
      )}
      {imageUrls.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {imageUrls.map((url, index) => (
            <li key={url}><AssetImage src={url} alt={`기록 사진 ${imageUrls.length}장 중 ${index + 1}번째`} className="aspect-square w-full rounded-xl object-cover" /></li>
          ))}
        </ul>
      )}
      {checks.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {checks.map((check) => <li key={check} className="rounded-full bg-(--chip) px-3 py-1.5 text-xs font-bold text-(--brand)">✓ {RECORD_CHECKS[serviceType][check]}</li>)}
        </ul>
      )}
      {memo && <p className="leading-6 break-words whitespace-pre-line">{memo}</p>}
    </div>
  );
}
