import { useEffect, useEffectEvent, useState } from "react";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

/** appear: 닫힌 문이 나타남 → open: 열림 / close: 닫힘 → vanish: 닫힌 문이 사라짐 */
export type DoorPhase = "appear" | "open" | "close" | "vanish";

export const DOOR_MS: Record<DoorPhase, number> = { appear: 240, open: 680, close: 620, vanish: 280 };

interface ClosetDoorOptions<Action> {
  isClosetOpen: boolean;
  /** 이 동작이 끝나면 옷장이 보이는지 */
  leadsToCloset: (action: Action) => boolean;
  /** 화면 내용을 실제로 바꾼다. 문이 완전히 닫혀 있을 때 부른다. */
  apply: (action: Action) => void;
}

/** 옷장에 들어가거나 나올 때만 문을 움직이고, 문 뒤에서 내용을 바꾼다. */
export function useClosetDoor<Action>({
  isClosetOpen,
  leadsToCloset,
  apply,
}: ClosetDoorOptions<Action>) {
  const reducedMotion = usePrefersReducedMotion();
  const [move, setMove] = useState<{ phase: DoorPhase; action: Action } | null>(null);
  const [waiting, setWaiting] = useState<{ action: Action } | null>(null);

  const start = (action: Action) => {
    const toCloset = leadsToCloset(action);
    if (reducedMotion || toCloset === isClosetOpen) apply(action);
    else setMove({ phase: toCloset ? "appear" : "close", action });
  };

  const goToNextPhase = useEffectEvent(() => {
    if (!move) return;
    if (move.phase === "appear" || move.phase === "close") {
      apply(move.action);
      setMove({ ...move, phase: move.phase === "appear" ? "open" : "vanish" });
      return;
    }
    setMove(null);
    if (waiting) {
      setWaiting(null);
      start(waiting.action);
    }
  });

  useEffect(() => {
    if (!move) return;
    const timer = window.setTimeout(goToNextPhase, DOOR_MS[move.phase]);
    return () => window.clearTimeout(timer);
  }, [move]);

  return {
    doorPhase: move?.phase ?? null,
    /** 문이 움직이는 중이면 끝난 뒤에 이어서 한다. */
    request: (action: Action) => (move ? setWaiting({ action }) : start(action)),
    /** 문이 움직이는 중이면 무시한다. 버튼을 여러 번 눌러도 한 번만 바뀐다. */
    requestOnce: (action: Action) => {
      if (!move) start(action);
    },
  };
}
