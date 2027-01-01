"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { useConfirm } from "@/components/useConfirm";
import { RECORD_CHECKS } from "@/entities/visit-record/types";
import type { ReservationAction, SellerReservation } from "../../reservationTypes";
import { stayText } from "../../reservations";
import { fetchSellerReservations, updateReservationStatus } from "../../reservationsApi";
import { useAutoRefresh } from "../../hooks/useAutoRefresh";
import { usePlace } from "../place/PlaceContext";
import { useSave } from "../place/useSave";
import { ReasonDialog } from "./ReasonDialog";
import { RecordDialog } from "./RecordDialog";

type ReservationState = {
  /** 아직 불러오지 못했으면 undefined */
  reservations?: SellerReservation[];
  /** 목록을 불러온 시각. 할 수 있는 처리와 남은 시간을 여기에 맞춘다. */
  now: number;
  isLoadFailed: boolean;
  reload: () => Promise<void>;
  isSaving: boolean;
  error?: string;
  message?: string;
  clearNotice: () => void;
  /** 한 번 확인하거나 이유를 받은 뒤 처리한다. 처리했으면 true. */
  act: (reservation: SellerReservation, action: ReservationAction) => Promise<boolean>;
  /** 이용을 마친 예약의 기록을 쓰는 창을 연다. */
  writeRecord: (reservation: SellerReservation) => void;
};

const ReservationContext = createContext<ReservationState | null>(null);

export function useReservations(): ReservationState {
  const state = useContext(ReservationContext);
  if (!state) throw new Error("ReservationProvider 안에서만 쓸 수 있어요.");
  return state;
}

const CONFIRMS = {
  confirmed: { question: "예약을 수락할까요?", ok: "수락하기" },
  completed: { question: "이용을 완료했나요?", ok: "이용 완료" },
  no_show: { question: "노쇼로 처리할까요?", ok: "노쇼 처리" },
};
const DONE: Record<ReservationAction, string> = {
  confirmed: "예약을 수락했어요.",
  rejected: "신청을 거절했어요.",
  canceled: "예약을 취소했어요.",
  completed: "이용 완료로 처리했어요.",
  no_show: "노쇼로 처리했어요.",
};

type Asking = { reservation: SellerReservation; action: "rejected" | "canceled"; answer: (isDone: boolean) => void };

/** 메뉴, 홈, 예약 화면이 같은 예약 목록을 본다. */
export function ReservationProvider({ children }: { children: ReactNode }) {
  const placeId = usePlace().place?.placeId;
  const [list, setList] = useState<{ reservations?: SellerReservation[]; now: number; isLoadFailed: boolean }>({ now: 0, isLoadFailed: false });
  const [message, setMessage] = useState<string>();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [writing, setWriting] = useState<SellerReservation | null>(null);
  const { confirm, dialog } = useConfirm();
  const { isSaving, error, setError, save } = useSave();
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    const reservations = await fetchSellerReservations().catch(() => null);
    if (request !== latest.current) return; // 늦게 온 예전 목록으로 덮지 않는다
    setList((old) => ({ reservations: reservations ?? old.reservations, now: Date.now(), isLoadFailed: !reservations }));
  }, []);

  useAutoRefresh(Boolean(placeId), reload);

  async function send({ reservationId, petName }: SellerReservation, action: ReservationAction, reason?: string) {
    let isDone = false;
    setMessage(undefined);
    await save(async () => {
      try {
        await updateReservationStatus(reservationId, action, reason);
        setMessage(`${petName} · ${DONE[action]}`);
        isDone = true;
      } finally {
        // 보호자가 먼저 취소했을 수 있어 실패해도 다시 불러온다
        await reload();
      }
    });
    return isDone;
  }

  function clearNotice() {
    setMessage(undefined);
    setError(undefined);
  }

  async function act(reservation: SellerReservation, action: ReservationAction) {
    clearNotice();
    if (action === "rejected" || action === "canceled") {
      return new Promise<boolean>((answer) => setAsking({ reservation, action, answer }));
    }
    const { question, ok } = CONFIRMS[action];
    const detail = `${reservation.petName} · ${reservation.serviceName}, ${stayText(reservation)}`;
    const isDone = (await confirm(question, ok, { detail })) && (await send(reservation, action));
    if (isDone && action === "completed" && reservation.serviceType in RECORD_CHECKS) setWriting(reservation);
    return isDone;
  }

  function closeReason(isDone: boolean) {
    asking?.answer(isDone);
    setAsking(null);
    setError(undefined);
  }

  return (
    <ReservationContext value={{ ...list, reload, isSaving, error, message, clearNotice, act, writeRecord: setWriting }}>
      {children}
      {dialog}
      {asking && (
        <ReasonDialog
          reservation={asking.reservation}
          action={asking.action}
          isSaving={isSaving}
          error={error}
          onSend={async (reason) => {
            if (await send(asking.reservation, asking.action, reason)) closeReason(true);
          }}
          onClose={() => closeReason(false)}
        />
      )}
      {writing && (
        <RecordDialog
          reservation={writing}
          onClose={(isSent) => {
            if (isSent) setMessage(`${writing.petName} · 기록을 보냈어요.`);
            setWriting(null);
          }}
        />
      )}
    </ReservationContext>
  );
}
