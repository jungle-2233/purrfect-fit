"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { ErrorText } from "@/components/Card";
import { useConfirm } from "@/components/useConfirm";
import { VisitRecordView } from "@/components/VisitRecordView";
import { RECORD_CHECKS, RECORD_TITLES } from "@/entities/visit-record/types";
import { PHOTO_GUIDE, PHOTO_TYPES } from "@/lib/photo";
import { PHOTO_MAX, useRecordPhotos } from "../../hooks/useRecordPhotos";
import { sendRecord } from "../../recordApi";
import type { SellerReservation } from "../../reservationTypes";
import { Chip, plainButton, primaryButton, TextArea } from "../place/fields";
import { useSave } from "../place/useSave";
import { MemoField } from "./MemoField";

type Props = { reservation: SellerReservation; onClose: (isSent: boolean) => void };

/** 이용을 마친 뒤 남기는 기록. 쓰지 않아도 되고, 보내기 전에 보호자가 볼 모습을 확인한다. */
export function RecordDialog({ reservation, onClose }: Props) {
  const { reservationId, petName, serviceName, serviceType } = reservation;
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { photos, isReading, error: photoError, add, remove } = useRecordPhotos();
  const [checks, setChecks] = useState<string[]>([]);
  const [memo, setMemo] = useState("");
  const [specialNote, setSpecialNote] = useState("");
  const [isPreview, setIsPreview] = useState(false);
  const { isSaving, error, save } = useSave();
  const { confirm, dialog } = useConfirm();
  const draft = { photos, checks, memo: memo.trim(), specialNote: specialNote.trim() };
  const hasDraft = photos.length > 0 || checks.length > 0 || Boolean(draft.memo || draft.specialNote);

  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function skip() {
    if (isSaving) return;
    if (hasDraft && !(await confirm("쓰던 기록을 지울까요?", "지우고 닫기", { detail: "이용 완료는 그대로예요.", cancelLabel: "계속 쓰기" }))) return;
    onClose(false);
  }

  const send = () => save(async () => {
    await sendRecord(reservationId, draft);
    onClose(true);
  });

  return (
    <>
      <dialog
        ref={ref}
        aria-labelledby={title}
        onCancel={(event) => {
          if (event.target !== event.currentTarget) return; // 사진 고르는 창을 그냥 닫은 것
          event.preventDefault();
          void skip();
        }}
        className="m-auto max-h-[92dvh] w-[min(520px,94vw)] overflow-y-auto rounded-[20px] bg-white p-6 text-foreground shadow-2xl backdrop:bg-foreground/40"
      >
        <h2 id={title} className="text-lg font-bold">{isPreview ? "이대로 보낼까요?" : `${RECORD_TITLES[serviceType]}을 남길까요?`}</h2>
        <p className="mt-1 text-sm text-(--sub)">{petName} · {serviceName}</p>

        {isPreview ? (
          <div className="mt-4 grid gap-4">
            <div className="rounded-xl border border-(--line) p-4">
              <VisitRecordView record={{ ...draft, serviceType, imageUrls: photos }} />
            </div>
            <p className="text-xs leading-5 text-(--sub)">보낸 뒤에는 고치거나 지울 수 없어요. {petName}의 사진과 내용이 맞는지 확인해 주세요. 보호자가 이 사진을 커뮤니티에 올릴 수 있어요.</p>
            <ErrorText id="record-send-error">{error}</ErrorText>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={isSaving} onClick={() => setIsPreview(false)} className={plainButton}>고치기</button>
              <button type="button" disabled={isSaving} onClick={() => void send()} className={primaryButton}>{isSaving ? "보내는 중" : "보호자에게 보내기"}</button>
            </div>
          </div>
        ) : (
          <div className="mt-4 grid gap-5">
            <div className="grid gap-2">
              <p className="text-xs text-(--sub)">사진 {photos.length}/{PHOTO_MAX} · {PHOTO_GUIDE}</p>
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {photos.map((photo, index) => (
                  <li key={photo} className="relative">
                    <AssetImage src={photo} alt={`고른 사진 ${index + 1}`} className="aspect-square w-full rounded-xl object-cover" />
                    <button type="button" aria-label={`사진 ${index + 1} 빼기`} onClick={() => remove(photo)} className="absolute top-1 right-1 size-7 cursor-pointer rounded-full bg-white text-sm font-bold shadow">✕</button>
                  </li>
                ))}
                {photos.length < PHOTO_MAX && (
                  <li>
                    <label className="grid aspect-square cursor-pointer place-items-center rounded-xl border border-dashed border-(--brand) bg-(--field) text-xs font-bold text-(--brand) has-focus-visible:outline-2 has-focus-visible:outline-(--brand)">
                      {isReading ? "여는 중" : "사진 추가"}
                      <input type="file" multiple disabled={isReading} accept={PHOTO_TYPES.join(",")} className="sr-only"
                        onChange={({ target }) => {
                          const files = Array.from(target.files ?? []);
                          target.value = ""; // 같은 사진을 다시 고를 수 있게 비운다
                          void add(files);
                        }} />
                    </label>
                  </li>
                )}
              </ul>
              <p className="text-xs text-(--sub)">사람 얼굴, 주소, 다른 아이가 나오지 않게 찍어 주세요.</p>
              <ErrorText id="record-photo-error">{photoError}</ErrorText>
            </div>
            <div role="group" aria-label="체크 항목" className="flex flex-wrap gap-1.5">
              {Object.entries(RECORD_CHECKS[serviceType]).map(([check, label]) => (
                <Chip key={check} isOn={checks.includes(check)} onClick={() => setChecks(checks.includes(check) ? checks.filter((one) => one !== check) : [...checks, check])}>{label}</Chip>
              ))}
            </div>
            <MemoField reservationId={reservationId} memo={memo} onChange={setMemo} />
            <div className="grid gap-1.5">
              <TextArea label="특이사항 (상처, 식사 거부 등)" value={specialNote} maxLength={500} onChange={(event) => setSpecialNote(event.target.value)} />
              <p className="text-xs leading-5 text-(--sub)">AI에 보내지 않고 적은 그대로 보호자에게 보여요. 급한 일은 기록을 기다리지 말고 먼저 연락하세요.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => void skip()} className={plainButton}>건너뛰기</button>
              <button type="button" disabled={!hasDraft || isReading} onClick={() => setIsPreview(true)} className={primaryButton}>보내기 전에 보기</button>
            </div>
            <p className="text-center text-xs text-(--sub)">건너뛰어도 이용 완료는 그대로예요. 3일 안에 예약 상세에서 쓸 수 있어요.</p>
          </div>
        )}
      </dialog>
      {dialog}
    </>
  );
}
