"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorText } from "@/components/Card";
import { askEveryVet, fetchMyConsults, playVet, sendFollowUp } from "../api";
import { CONSULT_STEPS, isUrgent, QUESTION_MAX } from "../consultText";
import { useList } from "../hooks/useList";
import { useSubmit } from "../hooks/useSubmit";
import { CONSULT_PATH } from "../text";
import type { Consult } from "../types";
import { ConsultCard } from "./ConsultCard";
import { ConsultFrame, PreviewTools } from "./ConsultFrame";
import { AiAnswer, MyQuestion, VetAnswer } from "./ConsultMessages";
import { AskFirst, MyDogGate } from "./MyDogGate";
import { cardStyle, fieldStyle, mainButton, softButton } from "./styles";
import { UrgentNotice } from "./UrgentNotice";

/** 수의사에게 보낸 상담 하나: 기다리기, 답변, 추가 질문, 끝 */
export function ConsultRoom({ consultId }: { consultId: string }) {
  return <MyDogGate next={`/community/consults/${consultId}`}>{() => <Room consultId={consultId} />}</MyDogGate>;
}

function Room({ consultId }: { consultId: string }) {
  const { items, isFailed, setItems } = useList(fetchMyConsults);
  if (isFailed) return <p role="alert" className="py-16 text-center text-[15px]">상담을 불러오지 못했어요. 새로고침해 주세요.</p>;
  if (!items) return <p role="status" className="py-16 text-center text-[15px] text-foreground-muted">상담을 불러오는 중이에요.</p>;
  const consult = items.find((other) => other.consultId === consultId);
  if (!consult) return <AskFirst title="상담을 찾지 못했어요." href={CONSULT_PATH} label="새 상담 시작" />;

  const { status, aiReply, vetName, vetAnswer, followUp, followUpAnswer } = consult;
  const isWaiting = status === "sent" || status === "taken" || status === "asked";

  return (
    <ConsultFrame>
      <ol aria-label="상담 진행" className="flex flex-wrap gap-2 text-[12px] font-bold">
        {CONSULT_STEPS.map((step, index) => (
          <li key={step.status} aria-current={step.status === status ? "step" : undefined}
            className="rounded-full bg-surface-muted px-2.5 py-1 text-brand aria-[current=step]:bg-brand aria-[current=step]:text-white">
            {index + 1}. {step.label}
          </li>
        ))}
      </ol>
      {followUp && isUrgent(followUp) && <UrgentNotice />}
      {isWaiting && <ConsultCard consult={consult} message={waitingMessage(consult)} onAskEveryone={async () => setItems(await askEveryVet(consultId))} />}
      <section aria-label="상담 내용" className={`flex flex-col gap-3 ${cardStyle}`}>
        <MyQuestion>{consult.title}</MyQuestion>
        <AiAnswer reply={aiReply} />
        {vetAnswer && <VetAnswer name={vetName}>{vetAnswer}</VetAnswer>}
        {status === "answered" && <FollowUpForm onSend={async (text) => setItems(await sendFollowUp(consultId, text))} />}
        {followUp && <MyQuestion>{followUp}</MyQuestion>}
        {followUpAnswer && <VetAnswer name={vetName}>{followUpAnswer}</VetAnswer>}
      </section>
      {status === "done" && (
        <div className="flex flex-col items-center gap-3.5 text-center">
          <p className="text-[15px] break-keep text-foreground-muted">이 상담은 끝났어요. 더 궁금하면 새 상담을 시작해 주세요.</p>
          <Link href={CONSULT_PATH} className={mainButton}>새 상담 시작</Link>
        </div>
      )}
      {isWaiting && (
        <PreviewTools>
          <button type="button" onClick={() => void playVet(consultId).then(setItems)} className={softButton}>
            {status === "sent" ? "수의사가 맡은 뒤 보기" : "수의사 답변이 온 뒤 보기"}
          </button>
        </PreviewTools>
      )}
    </ConsultFrame>
  );
}

function waitingMessage({ status, sentTo, regularVet }: Consult) {
  if (status === "taken") return { title: "수의사가 상담을 맡았어요", detail: "답변을 쓰고 있어요." };
  if (status === "asked") return { title: "추가 질문을 보냈어요", detail: "같은 수의사가 답변해요." };
  if (sentTo === "regular") return { title: "단골 병원이 확인하기를 기다려요", detail: `${regularVet} · 5시간 안에 맡지 않으면 공용 목록에도 올라가요.` };
  return { title: "수의사가 확인하기를 기다려요", detail: regularVet ? `${regularVet} · 다른 수의사에게도 보냈어요.` : "공용 목록에 올렸어요. 먼저 맡은 수의사가 답변해요." };
}

function FollowUpForm({ onSend }: { onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const { isSaving, error, submit } = useSubmit();
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (text.trim()) void submit(() => onSend(text), "보내지 못했어요. 잠시 뒤에 다시 보내 주세요."); }}>
      <div className="flex gap-2.5">
        <input type="text" aria-label="추가 질문" placeholder="예: 밥은 줘도 되나요?" value={text} maxLength={QUESTION_MAX} disabled={isSaving}
          onChange={(event) => setText(event.target.value)} className={`min-w-0 flex-1 ${fieldStyle}`} />
        <button type="submit" disabled={!text.trim() || isSaving} className={`shrink-0 ${mainButton}`}>{isSaving ? "보내는 중" : "보내기"}</button>
      </div>
      <p className="mt-2 text-[13px] text-foreground-muted">추가 질문은 1번만 할 수 있어요.</p>
      <ErrorText id="consult-follow-up-error">{error}</ErrorText>
    </form>
  );
}
