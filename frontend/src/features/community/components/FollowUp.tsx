"use client";

import { useState } from "react";
import { ErrorText } from "@/components/Card";
import { addFollowUp } from "../api";
import { useSubmit } from "../hooks/useSubmit";
import { BODY_MAX } from "../text";
import type { Consult } from "../types";
import { fieldStyle, mainButton, softButton } from "./styles";

/** 수의사 답변에 한 번만 더 묻는 칸 */
export function FollowUp({ consult: { consultId, followUp }, onSent }: { consult: Consult; onSent: (consults: Consult[]) => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const [body, setBody] = useState("");
  const { isSaving, error, submit } = useSubmit();

  if (followUp !== null) {
    return (
      <div className="rounded-xl bg-surface px-4 py-3 text-[15px]">
        <p className="font-bold">내 추가 질문</p>
        <p className="mt-1 leading-[1.6] break-words whitespace-pre-line">{followUp}</p>
        <p className="mt-2 text-[13px] text-foreground-muted">수의사 답변을 기다리고 있어요.</p>
      </div>
    );
  }
  if (!isOpen) return <button type="button" onClick={() => setIsOpen(true)} className={`self-start ${mainButton}`}>추가 질문하기 (1번 남음)</button>;
  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void submit(async () => onSent(await addFollowUp(consultId, body))); }}>
      <label className="text-[14px] font-bold">
        추가 질문
        <textarea autoFocus required rows={3} maxLength={BODY_MAX} value={body} onChange={(event) => setBody(event.target.value)} className={`mt-2 resize-y font-normal ${fieldStyle}`} />
      </label>
      <ErrorText id="follow-up-error">{error}</ErrorText>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setIsOpen(false)} className={softButton}>취소</button>
        <button type="submit" disabled={isSaving || body.trim() === ""} className={mainButton}>{isSaving ? "보내는 중" : "보내기"}</button>
      </div>
    </form>
  );
}
