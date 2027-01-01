"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ErrorText } from "@/components/Card";
import type { SellerReservation } from "../../reservationTypes";
import { stayText } from "../../reservations";
import { plainButton, TextArea } from "../place/fields";

const TEXTS = {
  rejected: { title: "신청을 거절할까요?", ok: "거절하기", reasons: ["그 시간은 예약이 어려워요.", "가게 사정으로 예약을 받기 어려워요."] },
  canceled: { title: "확정한 예약을 취소할까요?", ok: "예약 취소하기", reasons: ["가게 사정으로 그날 영업하지 못해요.", "담당자가 그 시간에 어려워졌어요."] },
};

type Props = {
  reservation: SellerReservation;
  action: keyof typeof TEXTS;
  isSaving: boolean;
  error?: string;
  onSend: (reason: string) => void;
  onClose: () => void;
};

/** 거절하거나 취소하는 이유를 받는 창. 보내지 못하면 적은 이유를 남겨 둔다. */
export function ReasonDialog({ reservation, action, isSaving, error, onSend, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [reason, setReason] = useState("");
  const [isEmpty, setIsEmpty] = useState(false);
  const text = TEXTS[action];

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  function change(next: string) {
    setReason(next);
    setIsEmpty(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason.trim()) return setIsEmpty(true);
    onSend(reason.trim());
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!isSaving) onClose();
      }}
      className="m-auto w-[min(440px,92vw)] rounded-[20px] bg-white p-6 text-foreground shadow-2xl backdrop:bg-foreground/40"
    >
      <form onSubmit={submit} className="grid gap-3">
        <h2 id={title} className="text-lg font-bold">{text.title}</h2>
        <p className="text-sm text-(--sub)">{reservation.petName} · {reservation.serviceName}<br />{stayText(reservation)}</p>
        <div className="flex flex-wrap gap-1.5">
          {text.reasons.map((one) => (
            <button key={one} type="button" onClick={() => change(one)}
              className="min-h-9 cursor-pointer rounded-full border border-(--line) bg-(--field) px-3 text-xs font-bold text-(--brand) hover:bg-(--chip)">
              {one}
            </button>
          ))}
        </div>
        <TextArea label="보호자에게 보일 이유 (꼭 적어 주세요)" value={reason} maxLength={300} onChange={(event) => change(event.target.value)} />
        <ErrorText id="reservation-reason-error">{isEmpty ? "이유를 적어 주세요." : error}</ErrorText>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={isSaving} onClick={onClose} className={plainButton}>돌아가기</button>
          <button type="submit" disabled={isSaving}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-danger px-4 text-sm font-bold text-white transition hover:opacity-90 disabled:cursor-default disabled:opacity-50">
            {isSaving ? "보내는 중" : text.ok}
          </button>
        </div>
      </form>
    </dialog>
  );
}
