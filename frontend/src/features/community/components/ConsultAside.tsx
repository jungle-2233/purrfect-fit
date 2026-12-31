import Link from "next/link";
import type { ReactNode, Ref } from "react";
import { ErrorText } from "@/components/Card";
import type { DogProfile } from "@/entities/pet/types";
import { fetchVets } from "../api";
import { dogFacts } from "../consultText";
import type { useConsult } from "../hooks/useConsult";
import { useList } from "../hooks/useList";
import type { AiReply, Consult } from "../types";
import { cardStyle, mainButton, softButton } from "./styles";
import { UrgentNotice } from "./UrgentNotice";

type Props = {
  dog: DogProfile | null;
  consult: ReturnType<typeof useConsult>;
  /** 보냈다는 제목. 보낸 뒤 초점을 여기로 옮긴다. */
  sentRef: Ref<HTMLHeadingElement>;
  /** 묻기 전에 보여 줄 진행 중인 상담 */
  children: ReactNode;
};

/** 상담 중일 때 오른쪽: 응급 안내, AI 답변, 수의사에게 보내기 */
export function ConsultAside({ dog, consult, sentRef, children }: Props) {
  const { lines, reply, sent, askError, retry } = consult;
  if (lines.length === 0) return <>{children}<HurryCard /></>;
  if (askError) {
    return (
      <section className={cardStyle}>
        <p role="alert" className="text-[15px]">{askError}</p>
        <button type="button" onClick={() => void retry()} className={`mt-3 w-full ${softButton}`}>다시 물어보기</button>
      </section>
    );
  }
  if (!reply) return <p role="status" className={`text-[15px] text-foreground-muted ${cardStyle}`}>답을 찾고 있어요.</p>;
  return (
    <>
      {reply.isUrgent && <UrgentNotice />}
      <ReplyCard reply={reply} />
      {/* 위험할 때는 수의사의 답을 기다리지 않도록 병원 안내만 보여 준다 */}
      {sent ? <SentCard sent={sent} titleRef={sentRef} /> : !reply.isUrgent && <SendCard dog={dog} consult={consult} />}
    </>
  );
}

function HurryCard() {
  return (
    <section className="rounded-[22px] bg-danger-soft p-5">
      <h2 className="text-[17px] font-bold tracking-[-0.02em]">급하면 기다리지 마세요</h2>
      <p className="mt-1 text-[14px] break-keep text-foreground-muted">피를 토하거나 축 늘어지면 바로 병원에 가세요.</p>
      <Link href="/nearby" className="mt-3.5 flex min-h-[46px] items-center justify-center rounded-full border border-danger bg-white px-5 text-[14px] font-bold text-danger hover:bg-danger-soft">24시간 동물병원 찾기</Link>
    </section>
  );
}

function ReplyCard({ reply }: { reply: AiReply }) {
  return (
    <section aria-label="AI 답변" role="status" className={cardStyle}>
      <p className="w-fit rounded-full bg-brand px-2.5 py-0.5 text-[12px] font-bold text-white">AI 답변</p>
      <p className="my-2 text-[16px] leading-[1.55] font-semibold break-keep">{reply.text}</p>
      {/* 임시: 지금은 모든 답변이 예시다. 상담 API를 연결하면 "답변 예시"를 지운다. */}
      <p className="text-[13px] break-keep text-foreground-muted">답변 예시 · 출처 {reply.source ?? "없음. 맞는 자료를 찾지 못했어요."}</p>
    </section>
  );
}

/** 보낼 내용을 보여 주고, 누르면 바로 보낸다. */
function SendCard({ dog, consult: { lines, isAsking, isSending, sendError, send } }: Pick<Props, "dog" | "consult">) {
  const { items: vets, isFailed } = useList(fetchVets);
  const regular = vets?.find(({ isRegular }) => isRegular);
  const button = (label: string, style: string, toEveryone: boolean) => (
    <button type="button" disabled={isAsking || isSending} onClick={() => void send(regular?.vetId ?? null, toEveryone)} className={`w-full ${style}`}>{label}</button>
  );
  return (
    <section className={cardStyle}>
      <h2 className="text-[18px] font-bold tracking-[-0.02em]">수의사에게도 물어볼까요?</h2>
      {isFailed ? <p role="alert" className="mt-1.5 text-[14px]">단골 병원을 확인하지 못했어요. 새로고침해 주세요.</p>
        : !vets ? <p role="status" className="mt-1.5 text-[14px] text-foreground-muted">단골 병원을 확인하는 중이에요.</p>
        : (
          <>
            <p className="mt-1.5 text-[14px] break-keep text-foreground-muted">
              {regular ? `${regular.name}에 먼저 보내요. 5시간 안에 맡지 않으면 공용 목록에도 올려요.` : "단골 병원이 없어서 바로 공용 목록에 올려요. 먼저 맡은 수의사가 답변해요."}
            </p>
            <div className="mt-3 rounded-2xl bg-personalized px-3.5 py-2.5 text-[13px]">
              <b>보낼 내용</b>
              <p tabIndex={0} aria-label="보낼 내용" className="max-h-[60px] overflow-y-auto wrap-anywhere whitespace-pre-line text-foreground-muted">{[...lines, dog && dogFacts(dog)].filter(Boolean).join("\n")}</p>
            </div>
            <div className="mt-3 flex flex-col gap-2">
              {regular ? <>{button("단골 병원에 보내기", mainButton, false)}{button("다른 수의사에게도 질문 남기기", softButton, true)}</> : button("수의사에게 물어보기", mainButton, false)}
            </div>
            <ErrorText id="consult-send-error">{sendError}</ErrorText>
          </>
        )}
    </section>
  );
}

function SentCard({ sent: { sentTo, regularVet }, titleRef }: { sent: Consult; titleRef: Ref<HTMLHeadingElement> }) {
  const to = sentTo === "regular" ? `${regularVet}에 보냈어요` : regularVet ? "다른 수의사에게도 보냈어요" : "공용 목록에 올렸어요";
  return (
    <section className={cardStyle}>
      <p className="w-fit rounded-full bg-warn-soft px-2.5 py-1 text-[12px] font-bold text-warn">수의사 확인 중</p>
      <h2 ref={titleRef} tabIndex={-1} className="mt-2.5 text-[18px] font-bold tracking-[-0.02em] break-keep outline-none">{to}</h2>
      <p className="mt-1.5 text-[14px] break-keep text-foreground-muted">답이 오면 알림으로 알려 드려요. 답변까지 시간이 걸릴 수 있어요.</p>
    </section>
  );
}
