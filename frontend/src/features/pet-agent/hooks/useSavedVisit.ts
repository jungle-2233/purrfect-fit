import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SavedVisit, WorkspaceSnapshot } from "../savedVisit";
import {
  currentOwner,
  findReturningVisit,
  isBackForwardLoad,
  markHistory,
  newVisitId,
  removeVisit,
  saveVisit,
  showRestored,
} from "../visitStorage";

const neverChanges = () => () => {};

/**
 * 뒤로 가기로 돌아왔으면 저장된 방문을 돌려준다.
 * 서버가 그린 화면을 이어받는 동안(isTakingOver)에는 서버와 똑같이 그려야 하므로, 끝난 뒤에 찾는다.
 */
export function useReturningVisit() {
  const isTakingOver = useSyncExternalStore(neverChanges, () => false, () => true);
  const [found, setFound] = useState<{ visit: SavedVisit | null } | null>(() =>
    isTakingOver ? null : { visit: findReturningVisit() },
  );
  if (!isTakingOver && !found) {
    setFound({ visit: isBackForwardLoad() ? findReturningVisit() : null });
  }

  useLayoutEffect(() => {
    if (found) showRestored();
  }, [found]);

  return { visit: found?.visit ?? null, isTakingOver };
}

interface VisitSaverOptions {
  visit: SavedVisit | null;
  /** 되살릴 방문을 다 찾기 전에는 저장하지 않는다. 방문 기록의 번호를 덮어쓰면 되살릴 수 없다. */
  isReady: boolean;
  snapshot: WorkspaceSnapshot;
  /** 상품 칸의 지금 스크롤 위치를 돌려준다 */
  getPaneScroll: () => number;
}

/** 아직 강아지에 맞춰 정한 것이 하나도 없는 상태 */
function isUntouched({ activeConditions, pinnedIds, proposals, lastNotice }: WorkspaceSnapshot) {
  return !activeConditions.length && !pinnedIds.length && !proposals.length && !lastNotice;
}

/** 화면 상태가 바뀔 때와 화면을 떠날 때 저장한다. 돌려준 함수는 상품을 누르는 순간에 부른다. */
export function useVisitSaver({ visit, isReady, snapshot, getPaneScroll }: VisitSaverOptions) {
  const [id] = useState(() => visit?.id ?? newVisitId());
  // 이 상태가 어느 강아지의 것인지. 화면에서 강아지를 바꿔도 남아 있는 조건은 전 강아지의 것이다.
  const madeFor = useRef<string | null>(null);

  const save = () => {
    const owner = currentOwner();
    if (madeFor.current === null || isUntouched(snapshot)) madeFor.current = owner;
    if (madeFor.current !== owner) return removeVisit(id);
    saveVisit({ id, owner, snapshot, scroll: { pane: getPaneScroll(), page: window.scrollY } });
  };
  const latestSave = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!isReady) return;
    latestSave.current = save;
    markHistory(id);
    save();
  });

  useLayoutEffect(() => {
    if (visit) window.scrollTo({ top: visit.scroll.page, behavior: "instant" });
  }, [visit]);

  useLayoutEffect(() => {
    const saveLatest = () => latestSave.current?.();
    window.addEventListener("pagehide", saveLatest);
    return () => {
      window.removeEventListener("pagehide", saveLatest);
      saveLatest();
    };
  }, []);

  return useCallback(() => {
    markHistory(id);
    latestSave.current?.();
  }, [id]);
}
