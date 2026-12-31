import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { cancelWalk, failureText, fetchWalks, isRefused, joinWalk, leaveWalk, openWalk, saveTemper } from "../api";
import type { Temper, WalkPlan, WalkState } from "../types";

/**
 * 한 강아지의 산책 성향과 모임 목록. 실패하면 error에 안내를 적는다.
 * place는 지금 화면의 주소다. 실패 안내는 그 화면에서만 보이고 다른 화면으로 가면 사라진다.
 */
export function useWalks(petId: string, place: string) {
  const [state, setState] = useState<WalkState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<{ text: string; place: string } | null>(null);
  /** 열려고 보낸 모임. 답을 못 받아 그대로 다시 누르면 같은 번호를 쓴다. */
  const opening = useRef<{ plan: string; walkId: string } | null>(null);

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
      setError({ text: failureText(cause, failure), place });
      if (isRefused(cause)) await fetchWalks(petId).then(setState, (again: unknown) => console.error("모임을 다시 불러오지 못했어요.", again));
    } finally {
      setIsBusy(false);
    }
  }

  useEffect(() => {
    let ignore = false;
    fetchWalks(petId)
      .then((next) => !ignore && setState(next))
      .catch((cause: unknown) => {
        console.error("산책 모임을 불러오지 못했어요.", cause);
        if (!ignore) setLoadError(failureText(cause, "산책 모임을 불러오지 못했어요. 새로고침해 주세요."));
      });
    return () => {
      ignore = true;
    };
  }, [petId]);

  /** 다른 참가자가 들어오거나 나갔을 때 다시 받는다. 못 받으면 오류를 낸다. */
  const refresh = useCallback(async () => setState(await fetchWalks(petId)), [petId]);

  function open(plan: WalkPlan, onDone: (walkId: string) => void) {
    const key = JSON.stringify(plan);
    if (opening.current?.plan !== key) opening.current = { plan: key, walkId: crypto.randomUUID() };
    const { walkId } = opening.current;
    return run(() => openWalk(petId, walkId, plan), "모임을 열지 못했어요. 한 번 더 눌러 주세요.", () => {
      opening.current = null; // 취소한 뒤 같은 조건으로 다시 열면 새 모임이어야 한다
      onDone(walkId);
    });
  }

  return {
    state,
    isBusy,
    loadError,
    error: error?.place === place ? error.text : null,
    refresh,
    saveTemper: (temper: Temper, onDone: () => void) => run(() => saveTemper(petId, temper), "저장하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    join: (walkId: string, onDone: () => void) => run(() => joinWalk(petId, walkId), "신청하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    leave: (walkId: string, onDone: () => void) => run(() => leaveWalk(walkId), "취소하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    open,
    cancel: (walkId: string, onDone: () => void) => run(() => cancelWalk(walkId), "모임을 취소하지 못했어요. 한 번 더 눌러 주세요.", onDone),
  };
}
