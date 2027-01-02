import { useRef, useState, type ReactNode, type Ref } from "react";
import { allergyNote, pastConsult } from "../consultText";
import type { Consult } from "../types";
import { cardStyle, replySide } from "./styles";

const myWord = "ml-auto w-fit max-w-[88%] rounded-[20px] rounded-br-[5px] bg-brand px-[18px] py-[11px] text-[16px] font-semibold wrap-anywhere whitespace-pre-line text-white";

/** 보호자가 적은 말을 차례로 남긴다. */
export function MyWords({ lines, title = "내가 쓴 말", titleRef }: { lines: string[]; title?: string; titleRef?: Ref<HTMLHeadingElement> }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 ref={titleRef} tabIndex={-1} className="text-right text-[12px] font-bold text-foreground-muted outline-none">{title}</h2>
      {lines.map((line, index) => <p key={index} className={myWord}>{line}</p>)}
    </section>
  );
}

/** 적어 둔 알레르기와 지난 수의사 답변. 알려 줄 것이 없으면 보이지 않는다. */
export function PetNotes({ reply, sent }: { reply: Consult; sent: Consult[] }) {
  const allergy = allergyNote(reply);
  const past = pastConsult(reply, sent);
  if (!allergy && !past) return null;
  return (
    <section className={`${cardStyle} ${replySide}`}>
      <h2 className="text-[17px] font-bold tracking-[-0.02em] break-keep">{reply.pet.name} 정보로 알려 드려요</h2>
      {allergy && <p className="mt-2 text-[14px] break-keep">{allergy}</p>}
      {past && <PastConsult key={past.consultId} consult={past} />}
    </section>
  );
}

/** 지난 상담. 지금 상담을 떠나지 않도록 이 자리에서 펼치고 접는다. */
function PastConsult({ consult: { question, vetAnswer, followUp, followUpAnswer } }: { consult: Consult }) {
  const [isOpen, setIsOpen] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  function toggle() {
    setIsOpen(!isOpen);
    // 긴 답변을 접으면 보던 자리가 사라져서 이 칸의 처음으로 돌아간다
    if (isOpen) requestAnimationFrame(() => top.current?.scrollIntoView({ block: "nearest" }));
  }
  return (
    <div ref={top} className="mt-3 scroll-mt-4 text-[14px] break-keep">
      <p>전에도 비슷한 걱정으로 수의사 답변을 받았어요. 이번 증상과 다를 수 있어요.</p>
      <div className="mt-2 rounded-2xl bg-safe-soft px-3.5 py-2.5 wrap-anywhere">
        {isOpen ? (
          <dl className="whitespace-pre-line [&_dd+dt]:mt-3 [&_dt]:font-bold">
            <dt>그때 물은 말</dt><dd>{question}</dd>
            <dt>수의사 답변</dt><dd>{vetAnswer}</dd>
            {followUp && <><dt>추가 질문</dt><dd>{followUp}</dd></>}
            {followUpAnswer && <><dt>추가 질문의 답변</dt><dd>{followUpAnswer}</dd></>}
          </dl>
        ) : <p className="line-clamp-3">{vetAnswer}</p>}
      </div>
      <button type="button" aria-expanded={isOpen} onClick={toggle} className="min-h-11 cursor-pointer font-bold text-brand underline">{isOpen ? "간략히 보기" : "지난 상담 보기"}</button>
    </div>
  );
}

/** 물은 말에 맞는 안내와 검토한 자료. AI는 위험과 주제만 고르고 글은 쓰지 않는다. 자료가 없으면 자료 카드도 없다. children은 안내와 자료 사이에 놓는다. */
export function ReplyCard({ consult: { aiAnswer, aiSources }, children }: { consult: Consult; children?: ReactNode }) {
  return (
    <>
      <section aria-label="안내" role="status" className={`w-fit ${cardStyle} ${replySide}`}>
        <p className="w-fit rounded-full bg-brand px-2.5 py-0.5 text-[12px] font-bold text-white">안내</p>
        <p className="mt-2 text-[16px] leading-[1.55] font-semibold break-keep whitespace-pre-line">{aiAnswer}</p>
      </section>
      {children}
      {aiSources.length > 0 && (
        <section className={`${cardStyle} ${replySide}`}>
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
