"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ErrorText } from "@/components/Card";
import { DELAY_REASONS, delayMessage, shipDateRange } from "../delayNotice";
import type { DelayReason, SellerOrder } from "../ordersTypes";
import { Chip, InputField, plainButton, primaryButton } from "./place/fields";

interface Props {
  order: SellerOrder;
  onSend: (orderId: string, shipDate: string, reason: DelayReason) => unknown;
  onClose: () => void;
}

/** 보낼 날짜와 이유를 골라 구매자에게 발송 지연을 알리는 창 */
export function DelayNoticeDialog({ order, onSend, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [{ min, max }] = useState(() => shipDateRange(Date.now()));
  const [day, setDay] = useState("");
  const [reason, setReason] = useState<DelayReason>("restock");
  const [error, setError] = useState<string>();

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!day || day < min || day > max) return setError("오늘부터 90일 안에서 날짜를 골라 주세요.");
    if (day === order.delayedUntil) return setError("이미 같은 날짜로 알렸어요. 다른 날짜를 골라 주세요.");
    onSend(order.orderId, day, reason);
    ref.current?.close();
  }

  return (
    <dialog ref={ref} aria-labelledby="delay-notice-title" onClose={onClose}
      className="m-auto w-[min(420px,92vw)] rounded-2xl bg-white p-6 text-foreground shadow-2xl backdrop:bg-foreground/40 backdrop:backdrop-blur-xs">
      <form onSubmit={submit} noValidate className="grid gap-4">
        <div>
          <h2 id="delay-notice-title" className="text-base font-bold">발송 지연 알리기</h2>
          <p className="mt-1 text-xs text-(--sub)">{order.orderCode}</p>
        </div>
        <div className="grid gap-1.5">
          <InputField label="언제 보낼 수 있나요?" type="date" min={min} max={max} value={day}
            aria-invalid={Boolean(error)} aria-describedby={error ? "delay-notice-error" : undefined}
            onChange={(event) => { setDay(event.target.value); setError(undefined); }} />
          <ErrorText id="delay-notice-error">{error}</ErrorText>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-xs text-(--sub)">이유</legend>
          <div className="flex flex-wrap gap-1.5">
            {DELAY_REASONS.map(({ value, label }) => <Chip key={value} isOn={reason === value} onClick={() => setReason(value)}>{label}</Chip>)}
          </div>
        </fieldset>
        <div>
          <p className="mb-1.5 text-xs text-(--sub)">구매자에게 이렇게 보여요</p>
          <p className="rounded-xl bg-(--field) px-3.5 py-3 text-sm leading-6">{delayMessage(order, reason, day)}</p>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => ref.current?.close()} className={plainButton}>취소</button>
          <button type="submit" className={primaryButton}>알림 보내기</button>
        </div>
      </form>
    </dialog>
  );
}
