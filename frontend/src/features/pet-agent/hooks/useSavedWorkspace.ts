import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { subscribeAuth } from "@/entities/session/sessionStore";
import type { ScrollPosition, WorkspaceSnapshot } from "../savedWorkspace";
import {
  currentOwner,
  isBackForward,
  markHistory,
  readSaved,
  reopenWhenStale,
  showRestored,
  writeSaved,
} from "../workspaceStorage";

/** 화면을 시작할 상태 */
export interface WorkspaceStart {
  /** 바뀌면 화면을 처음부터 다시 만든다 */
  key: number;
  /** 로그인한 사람과 고른 강아지. 서버가 그린 화면을 이어받는 동안에는 아직 모른다(null). */
  owner: string | null;
  snapshot?: WorkspaceSnapshot;
  /** 뒤로·앞으로 가기로 왔을 때만 있다 */
  scroll?: ScrollPosition;
}

function startFor(owner: string | null, key: number, isDocumentLoad: boolean): WorkspaceStart {
  const saved = owner === null ? null : readSaved(owner);
  if (!saved) return { key, owner };
  return { key, owner, snapshot: saved.snapshot, scroll: isBackForward(isDocumentLoad) ? saved.scroll : undefined };
}

/**
 * 마지막에 보던 상태를 찾는다. 로그아웃하거나 강아지를 바꾸면 처음 상태로 다시 시작한다.
 * 서버가 그린 화면을 이어받는 동안에는 서버와 똑같이 그려야 하므로, 끝난 뒤에 찾는다.
 */
export function useWorkspaceStart(petId: string | null | undefined): WorkspaceStart {
  const owner = useSyncExternalStore(
    subscribeAuth,
    () => petId === undefined ? null : currentOwner(petId),
    () => null,
  );
  const [start, setStart] = useState(() => startFor(owner, 0, false));
  if (start.owner !== owner) {
    const isTakenOver = start.owner === null;
    const next = startFor(owner, start.key + 1, isTakenOver);
    // 되살릴 것이 없으면 이어받은 화면을 그대로 쓴다
    setStart(isTakenOver && !next.snapshot ? { ...next, key: start.key } : next);
  }

  useLayoutEffect(() => {
    if (start.owner !== null) showRestored();
  }, [start]);

  return start;
}

/** 화면 상태가 바뀔 때와 화면을 떠날 때 저장한다. 돌려준 함수는 화면을 누르는 순간에 부른다. */
export function useWorkspaceSaver(
  { owner, scroll }: WorkspaceStart,
  petId: string | null,
  snapshot: WorkspaceSnapshot,
  getPaneScroll: () => number,
) {
  const latestSave = useRef<(() => void) | null>(null);

  useEffect(() => {
    // 되살릴 상태를 찾기 전에는 저장하지 않는다. 저장된 것을 덮어쓰게 된다.
    if (owner === null) return;
    latestSave.current = () => {
      // 로그아웃하거나 강아지를 바꿔서 사라지는 화면은 저장하지 않는다
      if (owner !== currentOwner(petId)) return;
      writeSaved({ owner, snapshot, scroll: { pane: getPaneScroll(), page: window.scrollY } });
    };
    markHistory();
    latestSave.current();
  });

  useLayoutEffect(() => {
    if (scroll) window.scrollTo({ top: scroll.page, behavior: "instant" });
  }, [scroll]);

  useLayoutEffect(() => {
    const saveLatest = () => latestSave.current?.();
    window.addEventListener("pagehide", saveLatest);
    const stopReopening = reopenWhenStale();
    return () => {
      window.removeEventListener("pagehide", saveLatest);
      stopReopening();
      saveLatest();
    };
  }, []);

  return useCallback(() => {
    if (!latestSave.current) return;
    markHistory();
    latestSave.current();
  }, []);
}
