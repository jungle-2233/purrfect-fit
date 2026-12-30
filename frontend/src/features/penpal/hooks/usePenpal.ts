import { startTransition, useCallback, useEffect, useState } from "react";
import { fetchPenpal, joinPenpal, leavePenpal, redrawPenpal, sendFirstLetter } from "../api";
import type { LetterDraft, PenpalState } from "../types";

/** 참여 상태, 뽑힌 상대, 편지함. 실패하면 앞의 상태를 그대로 두고 error에 안내를 적는다. */
export function usePenpal() {
  const [penpal, setPenpal] = useState<PenpalState | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** onDone에서 주소를 바꾸면 새 상태와 새 화면이 한꺼번에 나온다. */
  async function run(work: () => Promise<PenpalState>, failure: string, onDone?: (next: PenpalState) => void) {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const next = await work();
      startTransition(() => {
        onDone?.(next);
        setPenpal(next);
      });
    } catch (cause) {
      console.error(failure, cause);
      setError(failure);
    } finally {
      setIsBusy(false);
    }
  }

  useEffect(() => {
    let ignore = false;
    fetchPenpal()
      .then((next) => !ignore && setPenpal(next))
      .catch((cause: unknown) => {
        console.error("개개팅을 불러오지 못했어요.", cause);
        if (!ignore) setError("개개팅을 불러오지 못했어요. 새로고침해 주세요.");
      });
    return () => {
      ignore = true;
    };
  }, []);

  /** 편지를 읽거나 답장한 뒤 편지함을 다시 맞춘다. 실패해도 보던 편지는 그대로라 안내하지 않는다. */
  const refresh = useCallback(() => {
    fetchPenpal().then(setPenpal).catch((cause: unknown) => console.error("편지함을 새로 고치지 못했어요.", cause));
  }, []);

  return {
    penpal,
    isBusy,
    error,
    refresh,
    onJoined: setPenpal,
    rejoin: () => run(joinPenpal, "참여를 켜지 못했어요. 한 번 더 눌러 주세요."),
    leave: () => run(leavePenpal, "참여를 끄지 못했어요. 한 번 더 눌러 주세요."),
    redraw: () => run(redrawPenpal, "다시 뽑지 못했어요. 한 번 더 눌러 주세요."),
    send: (petId: string, draft: LetterDraft, myName: string, onSent: (next: PenpalState) => void) =>
      run(() => sendFirstLetter(petId, draft, myName), "편지를 보내지 못했어요. 쓴 내용은 그대로 있으니 다시 보내 주세요.", onSent),
  };
}
