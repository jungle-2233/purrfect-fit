import { useState } from "react";
import { failureText, reportPenpal } from "../api";
import type { PenpalState, ReportReason } from "../types";

/** 신고하는 이유를 받아 보낸다. 보낸 뒤의 새 상태는 완료 안내를 닫을 때까지 sent에 둔다. */
export function useReport(penpalId: string) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState("");
  const [isAsked, setIsAsked] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState<PenpalState | null>(null);

  let missing: string | null = null;
  if (reason === null) missing = "신고하는 이유를 골라 주세요.";
  else if (reason === "other" && !detail.trim()) missing = "어떤 일이 있었는지 적어 주세요.";

  async function send() {
    setIsAsked(true);
    setFailure(null);
    if (reason === null || missing || isSending) return;
    setIsSending(true);
    try {
      setSent(await reportPenpal(penpalId, { reason, detail: reason === "other" ? detail.trim() : null }));
    } catch (cause) {
      console.error("신고를 보내지 못했어요.", cause);
      setFailure(failureText(cause, "신고를 보내지 못했어요. 한 번 더 눌러 주세요."));
    } finally {
      setIsSending(false);
    }
  }

  return { reason, setReason, detail, setDetail, isSending, sent, send, message: failure ?? (isAsked ? missing : null) };
}
