"use client";

import Link from "next/link";
import { useSubmit } from "../hooks/useSubmit";
import { consultPath } from "../text";
import type { Consult } from "../types";
import { cardStyle, softButton } from "./styles";

/** 홈에 보여 주는 진행 중인 내 상담. 물은 말을 누르면 메인 안에서 상담을 연다. */
export function ConsultCard({ consult, onAskEveryone }: { consult: Consult; onAskEveryone: () => Promise<void> }) {
  const { isSaving, error, submit } = useSubmit();
  const { consultId, title, status, sentTo } = consult;
  const isAnswered = status === "answered";
  const isRegularOnly = status === "sent" && sentTo === "regular";

  return (
    <div className={cardStyle}>
      <p className={`w-fit rounded-full px-2.5 py-1 text-[12px] font-bold ${isAnswered ? "bg-safe-soft text-safe" : "bg-warn-soft text-warn"}`}>{isAnswered ? "수의사 답변 도착" : "수의사 확인 중"}</p>
      <h2 className="mt-2.5 text-[17px] font-bold break-keep">
        <Link href={consultPath(consultId)} scroll={false} className="line-clamp-2 hover:underline">{title}</Link>
      </h2>
      <p role="status" className="mt-1 text-[14px] break-keep text-foreground-muted">{cardDetail(consult)}</p>
      {isAnswered && <Link href={consultPath(consultId)} scroll={false} className={`mt-3 w-full ${softButton}`}>답변 보기</Link>}
      {isRegularOnly && (
        <button type="button" disabled={isSaving} onClick={() => void submit(onAskEveryone, "보내지 못했어요. 다시 눌러 주세요.")} className={`mt-3 w-full ${softButton}`}>다른 수의사에게도 질문 남기기</button>
      )}
      {error && <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p>}
      {!isAnswered && <p className="mt-2.5 text-[12px] leading-[1.6] break-keep text-foreground-muted">답변까지 시간이 걸릴 수 있어요. 응급이면 24시간 동물병원에 연락하세요.</p>}
    </div>
  );
}

function cardDetail({ status, sentTo, regularVet }: Consult) {
  if (status === "answered") return "추가 질문을 1번 할 수 있어요.";
  if (status === "taken") return "수의사가 답변을 쓰고 있어요.";
  if (status === "asked") return "추가 질문을 보냈어요.";
  if (sentTo === "regular") return "단골 병원에 보냈어요.";
  return regularVet ? "다른 수의사에게도 보냈어요." : "공용 목록에 올렸어요.";
}
