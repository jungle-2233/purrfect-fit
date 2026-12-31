"use client";

import Link from "next/link";
import { fetchConsults } from "../api";
import { useList } from "../hooks/useList";
import { agoText, petFacts } from "../text";
import type { Consult } from "../types";
import { EmergencyNotice } from "./ConsultNotices";
import { FollowUp } from "./FollowUp";
import { Icon } from "./icons";
import { Badge, Mark } from "./PostItem";
import { cardStyle } from "./styles";

/** 상담 하나와 답변. 수의사 답변과 AI 답변은 모양과 이름표로 구분한다. */
export function ConsultDetail({ consultId }: { consultId: string }) {
  const { items, isFailed, setItems } = useList(fetchConsults);
  const consult = items?.find((other) => other.consultId === consultId);

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <section aria-label="상담 내용" className="flex min-w-0 flex-1 flex-col gap-3.5">
        <div className={`flex flex-col gap-4 md:p-7 ${cardStyle}`}>
          <Link href="/community/consults" className="flex min-h-11 items-center gap-1.5 self-start text-[15px] font-semibold text-brand hover:underline">
            <Icon name="back" className="size-5" />상담 목록
          </Link>
          {isFailed && <p role="alert">상담을 불러오지 못했어요. 새로고침해 주세요.</p>}
          {!isFailed && !items && <p className="text-foreground-muted">상담을 불러오는 중이에요.</p>}
          {items && !consult && <h1 className="py-8 text-center text-[18px] font-bold">없거나 공개하지 않은 상담이에요.</h1>}
          {consult && <QuestionBody consult={consult} />}
        </div>
        {consult && <Answers consult={consult} onChange={setItems} />}
      </section>
      <aside aria-label="상담 안내" className="flex flex-col gap-6 lg:w-[300px] lg:shrink-0">
        <EmergencyNotice />
        {consult && <Steps consult={consult} />}
      </aside>
    </div>
  );
}

const text = "text-[16px] leading-[1.7] break-words whitespace-pre-line";

function QuestionBody({ consult }: { consult: Consult }) {
  const { title, body, topic, createdAt } = consult;
  return (
    <div className="flex gap-3">
      <Mark kind="Q" className="text-[26px]" />
      <div className="min-w-0">
        <h1 className="text-[24px] leading-[1.4] font-bold break-words">{title}</h1>
        <p className="mt-1 mb-3 text-[13px] text-foreground-muted">{[petFacts(consult), topic, agoText(createdAt, new Date())].filter(Boolean).join(" · ")}</p>
        <p className={text}>{body}</p>
      </div>
    </div>
  );
}

/** 급한 안내, 수의사 답변, AI 답변을 카드 하나씩으로 보여 준다. */
function Answers({ consult, onChange }: { consult: Consult; onChange: (consults: Consult[]) => void }) {
  const { isUrgent, vetAnswer, aiAnswer } = consult;
  return (
    <>
      {isUrgent && <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3.5 text-[16px] font-bold text-danger">급한 상황일 수 있어요. 답변을 기다리지 말고 바로 동물병원에 연락하세요.</p>}
      {vetAnswer && (
        <article aria-label="수의사 답변" className={`flex flex-col gap-4 border-2 border-safe md:px-6 ${cardStyle}`}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-safe-soft text-safe"><Icon name="vet" className="size-6" /></span>
            <div className="min-w-0 flex-1"><p className="text-[16px] font-bold">{vetAnswer.vetName} 수의사</p><p className="text-[13px] text-foreground-muted">{vetAnswer.hospitalName}</p></div>
            <Badge tone="done">면허 확인</Badge>
          </div>
          <p className={text}>{vetAnswer.body}</p>
          {consult.isMine && <FollowUp consult={consult} onSent={onChange} />}
        </article>
      )}
      {aiAnswer && (
        <article aria-label="AI 답변" className={`flex flex-col gap-3 md:px-6 ${cardStyle}`}>
          <span className="self-start"><Badge tone="wait">AI 답변</Badge></span>
          <p className={text}>{aiAnswer.body}</p>
          <p className="border-t border-surface-border pt-3 text-[13px] text-foreground-muted">출처: {aiAnswer.source}</p>
        </article>
      )}
      {!vetAnswer && !aiAnswer && <p className={`text-center text-[15px] ${cardStyle}`}>답변을 기다리고 있어요.</p>}
    </>
  );
}

function Steps({ consult: { aiAnswer, vetAnswer } }: { consult: Consult }) {
  const steps = [
    { label: "질문을 올렸어요", isDone: true },
    { label: aiAnswer ? "AI가 먼저 답했어요" : "AI 답변을 기다려요", isDone: aiAnswer !== null },
    { label: vetAnswer ? "수의사가 답했어요" : "수의사 답변은 아직 없어요", isDone: vetAnswer !== null },
  ];
  return (
    <section aria-label="상담 진행" className={cardStyle}>
      <h2 className="text-[17px] font-bold">상담 진행</h2>
      <ol className="mt-1">
        {steps.map(({ label, isDone }) => (
          <li key={label} className={`flex min-h-10 items-center gap-2.5 text-[15px] ${isDone ? "" : "text-foreground-muted"}`}>
            {isDone ? <Icon name="check" className="size-5 text-safe" /> : <span aria-hidden className="mx-1.5 size-2 rounded-full bg-brand-soft" />}
            {label}
          </li>
        ))}
      </ol>
      <p className="mt-2 border-t border-surface-border pt-3 text-[14px] leading-[1.6] text-foreground-muted">진단이나 처방을 대신하지 않는 상담이에요.</p>
    </section>
  );
}
