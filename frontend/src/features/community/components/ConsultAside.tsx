import Link from "next/link";
import type { ReactNode } from "react";
import { ErrorText } from "@/components/Card";
import { fetchVets } from "../api";
import { allergyNote, dogFacts, pastConsult } from "../consultText";
import type { useConsult } from "../hooks/useConsult";
import { useList } from "../hooks/useList";
import { consultPath } from "../text";
import type { Consult } from "../types";
import { cardStyle, mainButton, softButton } from "./styles";
import { UrgentNotice } from "./UrgentNotice";

type Props = {
  consult: ReturnType<typeof useConsult>;
  /** 수의사에게 보낸 내 상담. 최신순 */
  sent: Consult[];
  /** 묻기 전에 보여 줄 진행 중인 상담 */
  children: ReactNode;
};

/** 수의사에게 보내기 전 오른쪽: 응급 안내, 자료 안내, 수의사에게 보내기 */
export function ConsultAside({ consult, sent, children }: Props) {
  const { lines, reply, askError, retry } = consult;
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
      <ReplyCard consult={reply}>{!reply.isUrgent && <><PetNotes reply={reply} sent={sent} /><HurryCard /></>}</ReplyCard>
      {/* 위험할 때는 수의사의 답을 기다리지 않도록 병원 안내만 보여 준다 */}
      {!reply.isUrgent && <SendCard pet={reply.pet} consult={consult} />}
    </>
  );
}

/** 적어 둔 알레르기와 지난 수의사 답변. 알려 줄 것이 없으면 보이지 않는다. */
function PetNotes({ reply, sent }: { reply: Consult; sent: Consult[] }) {
  const allergy = allergyNote(reply);
  const past = pastConsult(reply, sent);
  if (!allergy && !past) return null;
  return (
    <section className={cardStyle}>
      <h2 className="text-[17px] font-bold tracking-[-0.02em] break-keep">{reply.pet.name} 정보로 알려 드려요</h2>
      {allergy && <p className="mt-2 text-[14px] break-keep">{allergy}</p>}
      {past && (
        <div className="mt-3 text-[14px] break-keep">
          <p>전에도 비슷한 걱정으로 수의사 답변을 받았어요. 이번 증상과 다를 수 있어요.</p>
          <p className="mt-2 line-clamp-3 rounded-2xl bg-safe-soft px-3.5 py-2.5 wrap-anywhere">{past.vetAnswer}</p>
          <Link href={consultPath(past.consultId)} scroll={false} className="inline-flex min-h-11 items-center font-bold text-brand underline">지난 상담 보기</Link>
        </div>
      )}
    </section>
  );
}

function HurryCard() {
  return (
    <section className="rounded-[22px] bg-danger-soft p-5">
      <h2 className="text-[17px] font-bold tracking-[-0.02em]">급하면 기다리지 마세요</h2>
      <p className="mt-1 text-[14px] break-keep text-foreground-muted">숨쉬기 힘들거나, 피를 토하거나, 축 늘어지거나, 배가 부풀면 바로 병원에 가세요.</p>
      <Link href="/nearby" className="mt-3.5 flex min-h-[46px] items-center justify-center rounded-full border border-danger bg-white px-5 text-[14px] font-bold text-danger hover:bg-danger-soft">24시간 동물병원 찾기</Link>
    </section>
  );
}

/** 물은 말에 맞는 안내와 검토한 자료. AI는 위험과 주제만 고르고 글은 쓰지 않는다. 자료가 없으면 자료 카드도 없다. children은 안내와 자료 사이에 놓는다. */
export function ReplyCard({ consult: { aiAnswer, aiSources }, children }: { consult: Consult; children?: ReactNode }) {
  return (
    <>
      <section aria-label="안내" role="status" className={cardStyle}>
        <p className="w-fit rounded-full bg-brand px-2.5 py-0.5 text-[12px] font-bold text-white">안내</p>
        <p className="mt-2 text-[16px] leading-[1.55] font-semibold break-keep whitespace-pre-line">{aiAnswer}</p>
      </section>
      {children}
      {aiSources.length > 0 && (
        <section className={cardStyle}>
          <h2 className="text-[17px] font-bold tracking-[-0.02em]">참고한 자료</h2>
          <ul className="mt-3 flex flex-col gap-4">
            {aiSources.map(({ sourceId, title, publisher, url, summary }) => (
              <li key={sourceId} className="text-[13px] leading-[1.55] break-keep text-foreground-muted">
                <p className="text-[14px] font-bold text-foreground">{title}</p>
                <p>{publisher}</p>
                <p className="mt-1 text-[14px] text-foreground">{summary}</p>
                <a href={url} target="_blank" rel="noreferrer" aria-label={`${title} 원문 보기 (새 창)`} className="inline-flex min-h-11 items-center font-bold text-brand underline">원문 보기</a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** 보낼 내용을 보여 주고, 누르면 바로 보낸다. */
function SendCard({ pet, consult: { lines, isAsking, isSending, sendError, send } }: { pet: Consult["pet"]; consult: Props["consult"] }) {
  const { items: vets, isFailed } = useList(fetchVets);
  const regular = vets?.find(({ isRegular }) => isRegular);
  const button = (label: string, style: string, toEveryone: boolean) => (
    <button type="button" disabled={isAsking || isSending} onClick={() => void send(toEveryone)} className={`w-full ${style}`}>{label}</button>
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
              <p tabIndex={0} aria-label="보낼 내용" className="max-h-[60px] overflow-y-auto wrap-anywhere whitespace-pre-line text-foreground-muted">{[...lines, dogFacts(pet)].filter(Boolean).join("\n")}</p>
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
