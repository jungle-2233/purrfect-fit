"use client";

import Link from "next/link";
import { useState } from "react";
import type { Consult } from "../types";

type Props = {
  consult: Consult;
  /** 상담 화면에서 쓰는 제목과 설명. 없으면 물은 말을 상담 화면으로 가는 링크로 보여 준다. */
  message?: { title: string; detail: string };
  onAskEveryone: () => Promise<void>;
};

/** 수의사의 답변을 기다리는 내 상담 */
export function ConsultCard({ consult, message, onAskEveryone }: Props) {
  const [isSending, setIsSending] = useState(false);
  const [isFailed, setIsFailed] = useState(false);
  const isRegularOnly = consult.sentTo === "regular";
  const sentTo = isRegularOnly ? "단골 병원에 보냈어요." : consult.regularVet ? "다른 수의사에게도 보냈어요." : "공용 목록에 올렸어요.";

  async function ask() {
    setIsSending(true);
    setIsFailed(false);
    try {
      await onAskEveryone();
    } catch (error) {
      console.error("다른 수의사에게 보내지 못했어요.", error);
      setIsFailed(true);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="rounded-[22px] bg-white p-5">
      <p className="w-fit rounded-full bg-warn-soft px-2.5 py-1 text-[12px] font-bold text-warn">수의사 확인 중</p>
      <h2 className="mt-2.5 text-[17px] font-bold break-keep">
        {message?.title ?? <Link href={`/community/consults/${consult.consultId}`} className="line-clamp-2 hover:underline">{consult.title}</Link>}
      </h2>
      <p role="status" className="mt-1 text-[14px] text-foreground-muted">{message?.detail ?? sentTo}</p>
      {isRegularOnly && consult.status === "sent" && (
        <button type="button" disabled={isSending} onClick={() => void ask()}
          className="mt-3 min-h-[46px] w-full cursor-pointer rounded-full border border-surface-border px-4 text-[14px] font-bold text-brand transition hover:bg-surface disabled:cursor-default disabled:opacity-50">
          다른 수의사에게도 질문 남기기
        </button>
      )}
      {isFailed && <p role="alert" className="mt-2 text-[13px] text-danger">보내지 못했어요. 다시 눌러 주세요.</p>}
      <p className="mt-2.5 text-[12px] leading-[1.6] break-keep text-foreground-muted">답변까지 시간이 걸릴 수 있어요. 응급이면 24시간 동물병원에 연락하세요.</p>
    </div>
  );
}
