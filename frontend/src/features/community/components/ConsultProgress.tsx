import type { ReactNode, Ref } from "react";
import { isUrgent } from "../consultText";
import type { Consult } from "../types";
import { AskEveryVetButton } from "./AskEveryVetButton";
import { ReplyCard } from "./ConsultAside";
import { cardStyle, softButton } from "./styles";
import { UrgentNotice } from "./UrgentNotice";

type Props = {
  consult: Consult;
  /** 가장 새로운 소식의 제목. 상태가 바뀌면 초점을 여기로 옮긴다. */
  newsRef: Ref<HTMLHeadingElement>;
  onAskEveryone: () => Promise<void>;
  onPlayVet: () => void;
};

/** 수의사에게 보낸 상담의 오른쪽: 기다리기, 수의사 답변, 추가 질문, 끝 */
export function ConsultProgress({ consult, newsRef, onAskEveryone, onPlayVet }: Props) {
  const { status, aiReply, vetName, vetAnswer, followUp, followUpAnswer } = consult;
  const waiting = waitingMessage(consult);
  return (
    <>
      {followUp && isUrgent(followUp) && <UrgentNotice />}
      {!followUp && <ReplyCard reply={aiReply} />}
      {vetAnswer && (
        <VetAnswer name={vetName} text={vetAnswer} titleRef={status === "answered" ? newsRef : undefined}>
          {status === "answered" && <p className="mt-2.5 text-[13px] break-keep text-foreground-muted">더 궁금하면 아래 입력칸에 적어 주세요. 추가 질문은 1번만 할 수 있어요.</p>}
        </VetAnswer>
      )}
      {followUp && (
        <p className="ml-auto w-fit max-w-[88%] rounded-[18px] bg-brand px-[18px] py-[11px] text-[15px] font-semibold wrap-anywhere whitespace-pre-line text-white">
          <span className="sr-only">내 추가 질문: </span>{followUp}
        </p>
      )}
      {followUpAnswer && <VetAnswer name={vetName} text={followUpAnswer} titleRef={newsRef} />}
      {waiting && (
        <section className={cardStyle}>
          <p className="w-fit rounded-full bg-warn-soft px-2.5 py-1 text-[12px] font-bold text-warn">수의사 확인 중</p>
          <h2 ref={newsRef} tabIndex={-1} className="mt-2.5 text-[18px] font-bold tracking-[-0.02em] break-keep outline-none">{waiting.title}</h2>
          <p className="mt-1.5 text-[14px] break-keep text-foreground-muted">{waiting.detail}</p>
          <AskEveryVetButton consult={consult} onAsk={onAskEveryone} />
        </section>
      )}
      {/* 임시: 수의사 화면이 없어도 다음 상태를 볼 수 있게 한다. 상담 API를 연결하면 playVet과 함께 지운다. */}
      {waiting && (
        <section aria-label="미리 보기용 버튼" className="rounded-[22px] border border-dashed border-brand/40 p-4">
          <p className="text-[13px] font-semibold break-keep text-foreground-muted">미리 보기용 버튼이에요. 실제 화면에는 나오지 않아요.</p>
          <button type="button" onClick={onPlayVet} className={`mt-2.5 w-full ${softButton}`}>{status === "sent" ? "수의사가 맡은 뒤 보기" : "수의사 답변이 온 뒤 보기"}</button>
        </section>
      )}
    </>
  );
}

function waitingMessage({ status, sentTo, regularVet }: Consult) {
  if (status === "taken") return { title: "수의사가 상담을 맡았어요", detail: "답변을 쓰고 있어요." };
  if (status === "asked") return { title: "추가 질문을 보냈어요", detail: "같은 수의사가 답변해요." };
  if (status !== "sent") return null;
  const title = sentTo === "regular" ? `${regularVet}에 보냈어요` : regularVet ? "다른 수의사에게도 보냈어요" : "공용 목록에 올렸어요";
  return { title, detail: "답이 오면 알림으로 알려 드려요. 답변까지 시간이 걸릴 수 있어요." };
}

/** 수의사가 쓴 답변. AI 답변과 색과 이름표가 다르다. */
function VetAnswer({ name, text, titleRef, children }: { name: string | null; text: string; titleRef?: Ref<HTMLHeadingElement>; children?: ReactNode }) {
  return (
    <section className="rounded-[22px] border border-safe/40 bg-safe-soft p-5">
      <h2 ref={titleRef} tabIndex={-1} className="w-fit rounded-full bg-safe px-2.5 py-0.5 text-[12px] font-bold text-white outline-none">수의사 답변</h2>
      <p className="my-2 text-[16px] leading-[1.55] font-semibold wrap-anywhere break-keep whitespace-pre-line">{text}</p>
      {/* 임시: 지금은 모든 답변이 예시다. 상담 API를 연결하면 "답변 예시"를 지운다. */}
      <p className="text-[13px] text-foreground-muted">답변 예시{name && ` · ${name}`}</p>
      {children}
    </section>
  );
}
