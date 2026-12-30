import { startTransition, useEffect, useState } from "react";
import { cancelWalk, fetchWalks, joinWalk, leaveWalk, openWalk, saveTemper, sendNotice } from "../api";
import type { Temper, WalkPlan, WalkState } from "../types";

/** 산책 성향과 모임 목록. 실패하면 앞의 상태를 그대로 두고 error에 안내를 적는다. */
export function useWalks() {
  const [state, setState] = useState<WalkState | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** onDone에서 주소를 바꾸면 새 상태와 새 화면이 한꺼번에 나온다. */
  async function run(work: () => Promise<WalkState>, failure: string, onDone?: () => void) {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const next = await work();
      startTransition(() => {
        onDone?.();
        setState(next);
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
    fetchWalks()
      .then((next) => !ignore && setState(next))
      .catch((cause: unknown) => {
        console.error("산책 모임을 불러오지 못했어요.", cause);
        if (!ignore) setError("산책 모임을 불러오지 못했어요. 새로고침해 주세요.");
      });
    return () => {
      ignore = true;
    };
  }, []);

  return {
    state,
    isBusy,
    error,
    saveTemper: (temper: Temper, onDone: () => void) => run(() => saveTemper(temper), "저장하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    join: (walkId: string, weightKg: number | null, onDone: () => void) =>
      run(() => joinWalk(walkId, weightKg), "신청하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    leave: (walkId: string, onDone: () => void) => run(() => leaveWalk(walkId), "취소하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    open: (walkId: string, plan: WalkPlan, onDone: () => void) =>
      run(() => openWalk(walkId, plan), "모임을 열지 못했어요. 한 번 더 눌러 주세요.", onDone),
    cancel: (walkId: string, onDone: () => void) => run(() => cancelWalk(walkId), "모임을 취소하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    notify: (walkId: string, notice: string, onDone: () => void) =>
      run(() => sendNotice(walkId, notice), "공지를 보내지 못했어요. 쓴 내용은 그대로 있으니 다시 보내 주세요.", onDone),
  };
}

export type WalksApi = ReturnType<typeof useWalks>;
