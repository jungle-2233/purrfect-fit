"use client";

import { useId, useState } from "react";
import { ErrorText } from "@/components/Card";
import { useSubmit } from "../hooks/useSubmit";
import { REASON_MAX } from "../text";
import { fieldStyle, mainButton, softButton } from "./styles";

/** 사진 글을 신고하는 이유를 쓰는 칸 */
export function ReportForm({ onSave, onClose }: { onSave: (reason: string) => Promise<void>; onClose: () => void }) {
  const errorId = useId();
  const [reason, setReason] = useState("");
  const { isSaving, error, submit } = useSubmit();
  return (
    <form aria-label="신고하기" className="mt-3 flex flex-col gap-3 rounded-2xl border border-surface-border p-4"
      onSubmit={(event) => { event.preventDefault(); void submit(() => onSave(reason)); }}>
      <label className="text-[14px] font-bold">
        신고하는 이유
        <textarea autoFocus required rows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} className={`mt-2 resize-y font-normal ${fieldStyle}`} />
      </label>
      <ErrorText id={errorId}>{error}</ErrorText>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={softButton}>취소</button>
        <button type="submit" disabled={isSaving || reason.trim() === ""} className={mainButton}>{isSaving ? "보내는 중" : "신고하기"}</button>
      </div>
    </form>
  );
}
