import { useState } from "react";

export const DETAIL_MAX = 200;

/** detail은 적은 글. 없으면 null */
export type ReportDraft<Reason extends string> = { reason: Reason; detail: string | null };

type Options<Reason extends string, Result> = {
  canAlwaysWrite: boolean;
  send: (draft: ReportDraft<Reason>) => Promise<Result>;
  failureText: (cause: unknown, fallback: string) => string;
};

/** 신고하는 이유를 받아 보낸다. 보낸 결과는 완료 안내를 닫을 때까지 sent에 둔다. */
export function useReport<Reason extends string, Result>({ canAlwaysWrite, send, failureText }: Options<Reason, Result>) {
  const [reason, setReason] = useState<Reason | null>(null);
  const [written, setWritten] = useState("");
  const [isAsked, setIsAsked] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState<{ result: Result } | null>(null);

  const detail = reason === "other" || canAlwaysWrite ? written.trim() || null : null;
  let missing: string | null = null;
  if (reason === null) missing = "신고하는 이유를 골라 주세요.";
  else if (reason === "other" && !detail) missing = "어떤 일이 있었는지 적어 주세요.";

  async function submit() {
    setIsAsked(true);
    setFailure(null);
    if (reason === null || missing || isSending) return;
    setIsSending(true);
    try {
      setSent({ result: await send({ reason, detail }) });
    } catch (cause) {
      console.error("신고를 보내지 못했어요.", cause);
      setFailure(failureText(cause, "신고를 보내지 못했어요. 한 번 더 눌러 주세요."));
    } finally {
      setIsSending(false);
    }
  }

  return { reason, setReason, written, setWritten, isSending, sent, send: submit, message: failure ?? (isAsked ? missing : null) };
}
