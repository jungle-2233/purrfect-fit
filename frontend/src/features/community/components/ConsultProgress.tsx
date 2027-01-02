import type { ReactNode, Ref } from "react";
import { isUrgent } from "../consultText";
import type { Consult } from "../types";
import { AskEveryVetButton } from "./AskEveryVetButton";
import { MyWords, ReplyCard } from "./ConsultReply";
import { cardStyle, replySide } from "./styles";
import { UrgentNotice } from "./UrgentNotice";

type Props = {
  consult: Consult;
  /** 가장 새로운 소식의 제목. 상태가 바뀌면 초점을 여기로 옮긴다. */
  newsRef: Ref<HTMLHeadingElement>;
};

/** 수의사에게 보낸 상담의 답: 자료 안내, 수의사 답변, 추가 질문과 그 답 */
export function ConsultProgress({ consult, newsRef, hospitals }: Props & { hospitals: ReactNode }) {
  const { status, vetName, vetAnswer, followUp, followUpVetName, followUpAnswer } = consult;
  return (
    <>
      {followUp && isUrgent(followUp) && <UrgentNotice key={consult.consultId} hospitals={hospitals} />}
      {!followUp && <ReplyCard consult={consult} />}
      {vetAnswer && (
        <VetAnswer name={vetName} text={vetAnswer} titleRef={status === "answered" ? newsRef : undefined}>
          {status === "answered" && <p className="mt-2.5 text-[13px] break-keep text-foreground-muted">더 궁금하면 위 입력칸에 적어 주세요. 추가 질문은 답변을 받고 7일 안에 1번만 할 수 있어요.</p>}
        </VetAnswer>
      )}
      {followUp && <MyWords lines={[followUp]} title="내 추가 질문" />}
      {followUpAnswer && <VetAnswer name={followUpVetName} text={followUpAnswer} titleRef={newsRef} />}
    </>
  );
}

/** 답을 기다리는 동안 오른쪽에 보이는 상태. 기다리지 않으면 보이지 않는다. */
export function ConsultWaiting({ consult, newsRef, onAskEveryone }: Props & { onAskEveryone: () => Promise<void> }) {
  const waiting = waitingMessage(consult);
  if (!waiting) return null;
  return (
    <section className={cardStyle}>
      <p className="w-fit rounded-full bg-warn-soft px-2.5 py-1 text-[12px] font-bold text-warn">수의사 확인 중</p>
      <h2 ref={newsRef} tabIndex={-1} className="mt-2.5 text-[18px] font-bold tracking-[-0.02em] break-keep outline-none">{waiting.title}</h2>
      <p className="mt-1.5 text-[14px] break-keep text-foreground-muted">{waiting.detail}</p>
      <AskEveryVetButton consult={consult} onAsk={onAskEveryone} />
    </section>
  );
}

function waitingMessage({ status, isOpenToAll, regularVetName }: Consult) {
  if (status === "taken") return { title: "수의사가 상담을 맡았어요", detail: "답변을 쓰고 있어요." };
  if (status === "asked") return { title: "추가 질문을 보냈어요", detail: "답이 오면 알림으로 알려 드려요." };
  if (status !== "sent") return null;
  const title = !isOpenToAll ? `${regularVetName}에 보냈어요` : regularVetName ? "다른 수의사에게도 보냈어요" : "공용 목록에 올렸어요";
  return { title, detail: "답이 오면 알림으로 알려 드려요. 답변까지 시간이 걸릴 수 있어요." };
}

/** 수의사가 쓴 답변. 자료 안내와 색과 이름표가 다르다. */
function VetAnswer({ name, text, titleRef, children }: { name: string | null; text: string; titleRef?: Ref<HTMLHeadingElement>; children?: ReactNode }) {
  return (
    <section className={`rounded-[22px] border border-safe/40 bg-safe-soft p-5 ${replySide}`}>
      <h2 ref={titleRef} tabIndex={-1} className="w-fit rounded-full bg-safe px-2.5 py-0.5 text-[12px] font-bold text-white outline-none">수의사 답변</h2>
      <p className="my-2 text-[16px] leading-[1.55] font-semibold wrap-anywhere break-keep whitespace-pre-line">{text}</p>
      {name && <p className="text-[13px] text-foreground-muted">{name}</p>}
      {children}
    </section>
  );
}
