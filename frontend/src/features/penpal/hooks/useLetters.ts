import { useEffect, useState } from "react";
import { fetchLetters, sendReply } from "../api";
import type { LetterDraft, PenpalLetter } from "../types";

/** 한 상대와 주고받은 편지. onChanged는 편지를 읽거나 답장해 편지함이 달라졌을 때 부른다. */
export function useLetters(penpalId: string, onChanged: () => void) {
  const [letters, setLetters] = useState<PenpalLetter[] | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchLetters(penpalId)
      .then((next) => {
        if (ignore) return;
        setLetters(next);
        onChanged();
      })
      .catch((cause: unknown) => {
        console.error("편지를 불러오지 못했어요.", cause);
        if (!ignore) setError("편지를 불러오지 못했어요. 새로고침해 주세요.");
      });
    return () => {
      ignore = true;
    };
  }, [penpalId, onChanged]);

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
      setError("답장을 보내지 못했어요. 쓴 내용은 그대로 있으니 다시 보내 주세요.");
      return false;
    } finally {
      setIsSending(false);
    }
  }

  return { letters, isSending, error, send };
}
