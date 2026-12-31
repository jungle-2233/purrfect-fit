import { useEffect, useRef, useState } from "react";
import { failureText, fetchLetters, isRefused, markRead, sendReply } from "../api";
import type { LetterDraft, PenpalLetter } from "../types";

/**
 * 한 상대와 주고받은 편지. 마지막 편지(lastLetterId)가 바뀌면 다시 가져온다.
 * onChanged는 편지를 읽거나 답장해 편지함이 달라졌을 때 부른다.
 */
export function useLetters(penpalId: string, lastLetterId: string, onChanged: () => void) {
  const [letters, setLetters] = useState<PenpalLetter[] | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 읽었다고 알린 마지막 편지 */
  const readId = useRef<string | null>(null);

  useEffect(() => {
    let ignore = false;
    async function read(next: PenpalLetter[]) {
      const last = next.findLast(({ isMine }) => !isMine);
      if (!last || last.letterId === readId.current) return;
      readId.current = last.letterId;
      try {
        await markRead(penpalId, last.letterId);
        onChanged();
      } catch (cause) {
        readId.current = null; // 다음 편지를 가져올 때 다시 알린다
        console.error("편지를 읽은 것으로 바꾸지 못했어요.", cause);
      }
    }
    fetchLetters(penpalId)
      .then((next) => {
        if (ignore) return;
        setLetters(next);
        setError(null);
        void read(next);
      })
      .catch((cause: unknown) => {
        console.error("편지를 불러오지 못했어요.", cause);
        if (!ignore) setError("편지를 불러오지 못했어요. 새로고침해 주세요.");
      });
    return () => {
      ignore = true;
    };
  }, [penpalId, lastLetterId, onChanged]);

  /** 보냈으면 true. 실패하면 쓴 글을 지우지 않도록 false를 돌려준다. */
  async function send(draft: LetterDraft): Promise<boolean> {
    if (isSending) return false;
    setIsSending(true);
    setError(null);
    try {
      const sent = await sendReply(penpalId, draft);
      setLetters((before) => [...(before ?? []), sent]);
      onChanged();
      return true;
    } catch (cause) {
      console.error("답장을 보내지 못했어요.", cause);
      setError(failureText(cause, "답장을 보내지 못했어요. 쓴 내용은 그대로 있으니 다시 보내 주세요."));
      if (isRefused(cause)) onChanged();
      return false;
    } finally {
      setIsSending(false);
    }
  }

  return { letters, isSending, error, send };
}
