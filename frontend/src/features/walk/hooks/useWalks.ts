import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { NOTICE_OPENED } from "@/components/notifications/inbox";
import { blockMember, cancelWalk, failureText, fetchWalks, isRefused, joinWalk, leaveWalk, openWalk, reportMember, saveTemper, sendNotice } from "../api";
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
  /** 보낸 공지. 모임 열기처럼 답을 못 받아 다시 보내면 같은 번호를 쓴다. */
  const sending = useRef<{ notice: string; noticeId: string } | null>(null);
  /** 가장 늦게 시작한 읽기의 순번. 그 뒤에 신청이나 취소가 끝나면 올려서 읽던 목록을 버린다. */
  const reading = useRef(0);

  /** 목록은 모두 여기서 읽는다. 읽는 동안 새로 읽기 시작했으면 늦게 온 답은 버린다. 못 받으면 오류를 낸다. */
  const refresh = useCallback(() => {
    const turn = ++reading.current;
    return fetchWalks(petId).then((next) => {
      if (turn !== reading.current) return;
      setLoadError(null);
      setState(next);
    });
  }, [petId]);

  /** refresh와 같지만 못 받으면 화면에 안내한다. */
  const load = useCallback(() => {
    const done = refresh();
    const turn = reading.current;
    return done.catch((cause: unknown) => {
      console.error("산책 모임을 불러오지 못했어요.", cause);
      if (turn === reading.current) setLoadError(failureText(cause, "산책 모임을 불러오지 못했어요. 새로고침해 주세요."));
    });
  }, [refresh]);

  /** onDone에서 주소를 바꾸면 새 상태와 새 화면이 한꺼번에 나온다. */
  async function run(work: () => Promise<WalkState>, failure: string, onDone?: () => void) {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const next = await work();
      reading.current++;
      setLoadError(null);
      startTransition(() => {
        onDone?.();
        setState(next);
      });
    } catch (cause) {
      console.error(failure, cause);
      setError({ text: failureText(cause, failure), place });
      if (isRefused(cause)) await load();
    } finally {
      setIsBusy(false);
    }
  }

  useEffect(() => {
    void load();
    window.addEventListener(NOTICE_OPENED, load);
    return () => window.removeEventListener(NOTICE_OPENED, load);
  }, [load]);

  function open(plan: WalkPlan, onDone: (walkId: string) => void) {
    const key = JSON.stringify(plan);
    if (opening.current?.plan !== key) opening.current = { plan: key, walkId: crypto.randomUUID() };
    const { walkId } = opening.current;
    return run(() => openWalk(petId, walkId, plan), "모임을 열지 못했어요. 한 번 더 눌러 주세요.", () => {
      opening.current = null; // 취소한 뒤 같은 조건으로 다시 열면 새 모임이어야 한다
      onDone(walkId);
    });
  }

  function notify(walkId: string, body: string, onDone: () => void) {
    const key = JSON.stringify([walkId, body]);
    if (sending.current?.notice !== key) sending.current = { notice: key, noticeId: crypto.randomUUID() };
    const { noticeId } = sending.current;
    return run(() => sendNotice(walkId, noticeId, body), "공지를 보내지 못했어요. 쓴 글은 그대로 있으니 다시 보내 주세요.", () => {
      sending.current = null; // 같은 글을 또 보내면 새 공지여야 한다
      onDone();
    });
  }

  /** 못 보내면 오류를 낸다. 안내는 신고 창이 한다. */
  async function report(walkId: string, memberId: string, draft: Parameters<typeof reportMember>[2]) {
    const next = await reportMember(walkId, memberId, draft);
    reading.current++;
    setState(next);
  }

  return {
    state,
    isBusy,
    loadError,
    error: error?.place === place ? error.text : loadError,
    /** 다른 참가자가 들어오거나 나갔거나 실시간 연결이 끊겼을 때 부른다. */
    refresh,
    saveTemper: (temper: Temper, onDone: () => void) => run(() => saveTemper(petId, temper), "저장하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    join: (walkId: string, onDone: () => void) => run(() => joinWalk(petId, walkId), "신청하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    leave: (walkId: string, onDone: () => void) => run(() => leaveWalk(walkId), "취소하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    open,
    notify,
    block: (walkId: string, memberId: string, onDone: () => void) => run(() => blockMember(walkId, memberId), "차단하지 못했어요. 한 번 더 눌러 주세요.", onDone),
    report,
    cancel: (walkId: string, onDone: () => void) => run(() => cancelWalk(walkId), "모임을 취소하지 못했어요. 한 번 더 눌러 주세요.", onDone),
  };
}
