import type { ReactNode } from "react";
import type { AiReply } from "../types";

/** 보호자가 물은 말 */
export function MyQuestion({ children }: { children: string }) {
  return (
    <p className="ml-auto w-fit max-w-[88%] rounded-[18px] bg-brand px-[18px] py-[11px] text-[15px] font-semibold wrap-anywhere whitespace-pre-line text-white">
      <span className="sr-only">내 질문: </span>{children}
    </p>
  );
}

/** AI 답변. 출처를 늘 함께 보여 준다. */
export function AiAnswer({ reply }: { reply: AiReply }) {
  return (
    <Answer label="AI 답변" box="border-brand-soft bg-surface" badge="bg-brand">
      <p>{reply.text}</p>
      <p className="mt-1 text-[13px] text-foreground-muted">출처 · {reply.source ?? "없음. 맞는 자료를 찾지 못했어요."}</p>
    </Answer>
  );
}

/** 수의사가 쓴 답변. AI 답변과 색과 이름표가 다르다. */
export function VetAnswer({ name, children }: { name: string | null; children: string }) {
  return (
    <Answer label="수의사 답변" box="border-safe/40 bg-safe-soft" badge="bg-safe">
      <p>{name && <><b>{name}</b> · </>}{children}</p>
    </Answer>
  );
}

function Answer({ label, box, badge, children }: { label: string; box: string; badge: string; children: ReactNode }) {
  return (
    <div className={`rounded-[18px] border-[1.5px] px-[18px] py-4 text-[15px] leading-[1.6] break-keep ${box}`}>
      <p className="mb-2 flex items-center gap-2 text-[12px] font-bold">
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-white ${badge}`}>{label}</span>
        {/* 임시: 지금은 모든 답변이 예시다. 상담 API를 연결하면 지운다. */}
        <span className="text-foreground-muted">예시 답변이에요. 실제 의학 정보가 아니에요.</span>
      </p>
      {children}
    </div>
  );
}
