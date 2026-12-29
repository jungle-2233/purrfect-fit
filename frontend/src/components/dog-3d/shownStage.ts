import { useSyncExternalStore } from "react";
import type { Stage } from "./AnimatedDogViewer";

// 3D 강아지는 하나를 준비하는 데 몇 초가 걸리고 메모리도 많이 쓴다.
// 그래서 같은 화면의 다른 칸에도 보여 줄 때는 하나 더 만들지 않고, 이미 나와 있는 강아지를 잠시 빌려 쓴다.
type Shown = { stage: Stage | null; isLent: boolean };

const NONE: Shown = { stage: null, isLent: false };
let shown = NONE;
const watchers = new Set<() => void>();

function change(next: Shown) {
  shown = next;
  for (const notify of watchers) notify();
}

function watch(notify: () => void) {
  watchers.add(notify);
  return () => {
    watchers.delete(notify);
  };
}

/** 다 나온 강아지를 빌려 갈 수 있게 알린다. 돌려받은 함수를 부르면 그만둔다. */
export function offerStage(stage: Stage) {
  change({ stage, isLent: false });
  return () => {
    if (shown.stage === stage) change(NONE);
  };
}

/** 강아지를 빌린다. 돌려받은 함수를 부르면 돌려준다. 데려오고 데려가는 일은 dog-stage.js의 lend와 comeHome이 한다. */
export function borrowStage(stage: Stage) {
  if (shown.stage === stage) change({ stage, isLent: true });
  return () => {
    if (shown.stage === stage) change({ stage, isLent: false });
  };
}

/** 지금 화면에 나와 있는 강아지. 아직 불러오는 중이거나 3D를 열지 못했으면 stage가 null이다. */
export const useShownStage = () => useSyncExternalStore(watch, () => shown, () => NONE);
