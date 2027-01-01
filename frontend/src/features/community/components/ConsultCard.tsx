"use client";

import Link from "next/link";
import { consultPath } from "../text";
import type { Consult, ConsultStatus } from "../types";
import { AskEveryVetButton } from "./AskEveryVetButton";
import { cardStyle, softButton } from "./styles";

/** 새로 물을 때 옆에 보여 주는 진행 중인 내 상담. 물은 말을 누르면 메인 안에서 상담을 연다. */
export function ConsultCard({ consult, onAskEveryone }: { consult: Consult; onAskEveryone: () => Promise<void> }) {
  const { consultId, question, status } = consult;
  const isAnswered = status === "answered";

  return (
    <div className={cardStyle}>
      <ConsultBadge status={status} />
      <h2 className="mt-2.5 text-[17px] font-bold break-keep">
        <Link href={consultPath(consultId)} scroll={false} className="line-clamp-2 hover:underline">{question}</Link>
      </h2>
      <p role="status" className="mt-1 text-[14px] break-keep text-foreground-muted">{cardDetail(consult)}</p>
      {isAnswered && <Link href={consultPath(consultId)} scroll={false} className={`mt-3 w-full ${softButton}`}>답변 보기</Link>}
      <AskEveryVetButton consult={consult} onAsk={onAskEveryone} />
      {!isAnswered && <p className="mt-2.5 text-[12px] leading-[1.6] break-keep text-foreground-muted">답변까지 시간이 걸릴 수 있어요. 응급이면 24시간 동물병원에 연락하세요.</p>}
    </div>
  );
}

/** 답변이 왔는지 알리는 표시 */
export function ConsultBadge({ status }: { status: ConsultStatus | null }) {
  const isAnswered = status === "answered";
  return <p className={`w-fit shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold ${isAnswered ? "bg-safe-soft text-safe" : "bg-warn-soft text-warn"}`}>{isAnswered ? "수의사 답변 도착" : "수의사 확인 중"}</p>;
}

export function cardDetail({ status, isOpenToAll, regularVetName }: Consult) {
  if (status === "answered") return "추가 질문을 1번 할 수 있어요.";
  if (status === "taken") return "수의사가 답변을 쓰고 있어요.";
  if (status === "asked") return "추가 질문을 보냈어요.";
  if (!isOpenToAll) return "단골 병원에 보냈어요.";
  return regularVetName ? "다른 수의사에게도 보냈어요." : "공용 목록에 올렸어요.";
}
