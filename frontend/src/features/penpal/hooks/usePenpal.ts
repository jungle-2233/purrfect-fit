import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { setUnreadLetter } from "@/entities/penpal/unreadLetter";
import { isLoginRequired } from "@/entities/pet/api";
import { failureText, fetchPenpal, isRefused, joinPenpal, leavePenpal, redrawPenpal, sendFirstLetter } from "../api";
import { isUnread } from "../text";
import type { LetterDraft, PenpalState } from "../types";

const POLL_MS = 5000;

/** 참여 상태, 뽑힌 상대, 편지함. 실패하면 앞의 상태를 그대로 두고 error에 안내를 적는다. */
export function usePenpal() {
  const [penpal, setPenpal] = useState<PenpalState | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 상태를 새로 정할 때마다 는다. 먼저 물어본 답이 늦게 와서 새 상태를 덮는 일을 막는다. */
  const version = useRef(0);

  const apply = useCallback((next: PenpalState) => {
    version.current += 1;
    setPenpal(next);
  }, []);

  const load = useCallback(async () => {
    const mine = (version.current += 1);
    const next = await fetchPenpal();
    if (mine === version.current) setPenpal(next);
  }, []);

  /** 편지를 읽거나 답장한 뒤 편지함을 다시 맞춘다. 실패해도 보던 화면은 그대로라 안내하지 않는다. */
  const refresh = useCallback(() => {
    load().catch((cause: unknown) => console.error("편지함을 새로 고치지 못했어요.", cause));
  }, [load]);

  /** onDone에서 주소를 바꾸면 새 상태와 새 화면이 한꺼번에 나온다. */
  async function run(work: () => Promise<PenpalState>, failure: string, onDone?: (next: PenpalState) => void) {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const next = await work();
      startTransition(() => {
        onDone?.(next);
        apply(next);
      });
    } catch (cause) {
      console.error(failure, cause);
      setError(failureText(cause, failure));
      if (isRefused(cause)) refresh();
    } finally {
      setIsBusy(false);
    }
  }

  useEffect(() => {
    load().catch((cause: unknown) => {
      console.error("개개팅을 불러오지 못했어요.", cause);
      setError("개개팅을 불러오지 못했어요. 새로고침해 주세요.");
    });
  }, [load]);

  useEffect(() => {
    if (penpal) setUnreadLetter(penpal.threads.some(isUnread));
  }, [penpal]);

  // 화면이 보이는 동안 새 편지를 확인한다. 참여하기 전에는 올 편지가 없다
  const isWatching = penpal !== null && (penpal.isOn || penpal.threads.length > 0);
  useEffect(() => {
    if (!isWatching) return;
    let isLoading = false;
    async function check() {
      if (document.hidden || isLoading) return;
      isLoading = true;
      try {
        await load();
      } catch (cause) {
        if (isLoginRequired(cause)) stop();
        else console.error("새 편지를 확인하지 못했어요.", cause);
      } finally {
        isLoading = false;
      }
    }
    const timer = window.setInterval(check, POLL_MS);
    document.addEventListener("visibilitychange", check);
    function stop() {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    }
    return stop;
  }, [isWatching, load]);

  return {
    penpal,
    isBusy,
    error,
    clearError: () => setError(null),
    refresh,
    setPenpal: apply,
    rejoin: () => run(() => joinPenpal(), "참여를 켜지 못했어요. 한 번 더 눌러 주세요."),
    leave: () => run(leavePenpal, "참여를 끄지 못했어요. 한 번 더 눌러 주세요."),
    redraw: () => run(redrawPenpal, "다시 뽑지 못했어요. 한 번 더 눌러 주세요."),
    send: (petId: string, draft: LetterDraft, onSent: (next: PenpalState) => void) =>
      run(() => sendFirstLetter(petId, draft), "편지를 보내지 못했어요. 쓴 내용은 그대로 있으니 다시 보내 주세요.", onSent),
  };
}
