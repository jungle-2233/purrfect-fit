import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPush } from "../pushMotion";
import type { WorkspaceView } from "../../types";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion";

/** 위쪽 점선과 이름표만 먼저 보여 주는 시간(ms). 사진이 늦으면 PHOTO_WAIT까지 기다린다. */
const FIRST_LOOK = 120;
const PHOTO_WAIT = 300;

export interface Layer {
  id: number;
  view: WorkspaceView;
  content: ReactNode;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function photosReady(area: HTMLElement) {
  const photos = Array.from(area.querySelectorAll("img"), (photo) => photo.decode().catch(() => {}));
  return Promise.race([Promise.all(photos), wait(PHOTO_WAIT)]);
}

/**
 * 같은 칸에서 view가 바뀌면 원래 상품을 잠시 남겨 두고, 새 화면이 위에서 펼쳐지며 아래로 밀어내게 한다.
 * 돌려준 pane의 자식은 outgoing(있을 때), current 순서이고, 각각 첫 자식이 내용이어야 한다.
 */
export function usePushAway(view: WorkspaceView, content: ReactNode) {
  const reducedMotion = usePrefersReducedMotion();
  const [current, setCurrent] = useState<Layer>({ id: 0, view, content });
  const [outgoing, setOutgoing] = useState<Layer | null>(null);
  const pane = useRef<HTMLDivElement>(null);

  if (current.view !== view) {
    setCurrent({ id: current.id + 1, view, content });
    setOutgoing(reducedMotion ? null : current);
  } else if (current.content !== content) {
    setCurrent({ ...current, content });
  }

  useLayoutEffect(() => {
    const area = pane.current;
    if (!outgoing || !area) return;
    const [below, above] = Array.from(area.children, (layer) => layer.firstElementChild as HTMLElement);
    const push = createPush(area, above, below);
    let isStopped = false;
    push.hold();

    // 좁은 화면에서는 상품 칸이 아직 화면 아래에 있을 수 있다. 보일 때 시작한다.
    const observer = new IntersectionObserver(
      async ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        await Promise.all([photosReady(above), wait(FIRST_LOOK)]);
        if (!isStopped) push.run(() => setOutgoing(null));
      },
      { rootMargin: "0px 0px -100px 0px" },
    );
    observer.observe(area);

    return () => {
      isStopped = true;
      observer.disconnect();
      push.stop();
    };
  }, [outgoing]);

  return { pane, current, outgoing };
}
