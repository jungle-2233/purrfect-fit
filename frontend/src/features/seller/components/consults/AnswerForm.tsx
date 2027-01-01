"use client";

import { useState, type FormEvent } from "react";
import { ErrorText, Note } from "@/components/Card";
import { useConfirm } from "@/components/useConfirm";
import { PRIVATE_DRAFT } from "@/entities/session/privateDraft";
import type { VetConsult } from "../../consultTypes";
import { primaryButton, TextArea } from "../place/fields";

const ANSWER_MAX = 2000;

type Props = { userId?: string; consult: VetConsult; isSaving: boolean; onSend: (answer: string) => Promise<boolean> };

/** 목록에 다녀오거나 새로고침해도 쓰던 답변이 남게, 이 탭에 회원별로 저장한다. 보내거나 로그아웃하면 지운다. */
export function AnswerForm({ userId, consult, isSaving, onSend }: Props) {
  const isFirst = consult.vetAnswer === null;
  const draftKey = userId && `${PRIVATE_DRAFT}vet-answer:${userId}:${consult.consultId}:${isFirst ? "first" : "follow-up"}`;
  const [answer, setAnswer] = useState(() => (draftKey && sessionStorage.getItem(draftKey)) || "");
  const [error, setError] = useState<string>();
  const { confirm, dialog } = useConfirm();

  function write(text: string) {
    setAnswer(text);
    setError(undefined);
    if (draftKey) sessionStorage.setItem(draftKey, text);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!answer.trim()) return setError("답변을 적어 주세요.");
    const detail = "보호자에게 바로 보이고, 보낸 뒤에는 고칠 수 없어요.";
    if ((await confirm("답변을 보낼까요?", "보내기", { detail })) && (await onSend(answer.trim()))) {
      if (draftKey) sessionStorage.removeItem(draftKey);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      {dialog}
      <TextArea label={isFirst ? "답변" : "추가 답변"} rows={8} maxLength={ANSWER_MAX} value={answer} disabled={isSaving}
        placeholder="보호자에게 보일 답변을 적어 주세요" aria-describedby="answer-error" onChange={(event) => write(event.target.value)} />
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-(--sub)">{answer.length.toLocaleString("ko-KR")} / {ANSWER_MAX.toLocaleString("ko-KR")}자</span>
        <button type="submit" disabled={isSaving} className={primaryButton}>{isSaving ? "보내는 중" : "답변 보내기"}</button>
      </div>
      <ErrorText id="answer-error">{error}</ErrorText>
      <Note>진단이나 처방이 아닌 상담 답변이에요. 진찰이 필요하면 병원에 오라고 적어 주세요.</Note>
    </form>
  );
}
