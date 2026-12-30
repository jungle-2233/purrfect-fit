import { useEffect, useState } from "react";
import { fetchPenpal, redrawPenpal, sendFirstLetter } from "../api";
import type { PenpalState } from "../types";

/** 참여 상태와 뽑힌 상대. 실패하면 앞의 상태를 그대로 두고 error에 안내를 적는다. */
export function usePenpal() {
  const [penpal, setPenpal] = useState<PenpalState | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<PenpalState | void>, failure: string): Promise<boolean> {
    if (isBusy) return false;
    setIsBusy(true);
    setError(null);
    try {
      const next = await work();
      if (next) setPenpal(next);
      return true;
    } catch (cause) {
      console.error(failure, cause);
      setError(failure);
      return false;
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

  return {
    penpal,
    isBusy,
    error,
    onJoined: setPenpal,
    redraw: () => run(redrawPenpal, "다시 뽑지 못했어요. 한 번 더 눌러 주세요."),
    send: (petId: string, body: string) => run(() => sendFirstLetter(petId, body), "편지를 보내지 못했어요. 쓴 내용은 그대로 있으니 다시 보내 주세요."),
  };
}
