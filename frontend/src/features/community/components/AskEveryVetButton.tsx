"use client";

import { useSubmit } from "../hooks/useSubmit";
import type { Consult } from "../types";
import { softButton } from "./styles";

/** 단골 병원의 답을 기다리는 상담을 다른 수의사에게도 보내는 버튼. 이미 보냈거나 누가 맡았으면 없다. */
export function AskEveryVetButton({ consult: { status, sentTo }, onAsk }: { consult: Consult; onAsk: () => Promise<void> }) {
  const { isSaving, error, submit } = useSubmit();
  if (status !== "sent" || sentTo !== "regular") return null;
  return (
    <>
      <button type="button" disabled={isSaving} onClick={() => void submit(onAsk, "보내지 못했어요. 다시 눌러 주세요.")} className={`mt-3 w-full ${softButton}`}>다른 수의사에게도 질문 남기기</button>
      {error && <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p>}
    </>
  );
}
