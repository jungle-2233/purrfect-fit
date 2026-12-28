import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ViewArrival, WorkspaceView } from "../../types";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion";

const SLIDE = { duration: 280, easing: "cubic-bezier(0.25, 0.8, 0.35, 1)" };

// 화면이 왼쪽부터 놓인 순서. 오른쪽에 있는 화면은 오른쪽에서, 왼쪽에 있는 화면은 왼쪽에서 들어온다.
const PLACE: Record<WorkspaceView, number> = { recommend: 0, results: 1, closet: 2 };

interface Pane {
  id: number;
  view: WorkspaceView;
  content: ReactNode;
}

interface Slide {
  /** 밀려나는 화면들. 마지막이 바로 전에 보던 화면이다. */
  leaving: Pane[];
  /** 새 화면이 들어오는 쪽. 1은 오른쪽, -1은 왼쪽 */
  side: number;
}

function sideOf(view: WorkspaceView, from: WorkspaceView) {
  return Math.sign(PLACE[view] - PLACE[from]);
}

function nextSlide(slide: Slide | null, current: Pane, view: WorkspaceView): Slide {
  const side = sideOf(view, current.view);
  // 아직 밀려나는 중인 화면 가운데 새 화면이 들어올 쪽에 있는 것은 자리가 겹치므로 뺀다
  const others = (slide?.leaving ?? []).filter((pane) => sideOf(pane.view, current.view) !== side);
  return { leaving: [...others, current], side };
}

/** 지금 왼쪽·오른쪽으로 얼마나 밀려 있는지(%) */
function shiftOf(element: HTMLElement) {
  return (new DOMMatrix(getComputedStyle(element).transform).m41 / element.offsetWidth) * 100;
}

const at = (percent: number) => ({ transform: `translateX(${percent}%)` });

/**
 * 버튼으로 화면이 바뀌면 전 화면과 새 화면을 나란히 붙여 옆으로 민다.
 * 움직이는 중에 또 바뀌면 그 자리에서 이어서 움직여 빈 곳이 생기지 않는다.
 * 돌려준 track의 자식은 leaving 순서대로, 그다음 current 하나여야 한다.
 */
export function useViewSlide(view: WorkspaceView, content: ReactNode, arrival: ViewArrival) {
  const reducedMotion = usePrefersReducedMotion();
  const [current, setCurrent] = useState<Pane>({ id: 0, view, content });
  const [slide, setSlide] = useState<Slide | null>(null);
  const track = useRef<HTMLDivElement>(null);

  if (current.view !== view) {
    if (arrival === "replace") {
      // 대화 검색은 이전 상품을 밀어내지 않고 같은 자리에 로딩 카드를 표시한다.
      setCurrent({ id: current.id + 1, view, content });
      setSlide(null);
    } else if (arrival === "slide") {
      setCurrent({ id: current.id + 1, view, content });
      setSlide(reducedMotion ? null : nextSlide(slide, current, view));
    } else {
      // 칸(id)은 그대로 두고 내용만 바꾼다. 그 칸이 안에서 원래 상품을 밀어낸다.
      setCurrent({ id: current.id, view, content });
    }
  } else if (current.content !== content) {
    setCurrent({ ...current, content });
  }

  useLayoutEffect(() => {
    if (!slide || !track.current) return;
    const panes = Array.from(track.current.children) as HTMLElement[];
    const entering = panes.pop();
    if (!entering) return;

    const shifts = panes.map(shiftOf);
    const start = shifts[shifts.length - 1] + slide.side * 100;
    panes.forEach((pane, index) => {
      pane.animate([at(shifts[index]), at(shifts[index] - start)], { ...SLIDE, fill: "forwards" });
    });
    const enter = entering.animate([at(start), at(0)], SLIDE);
    enter.onfinish = () => setSlide(null);
    return () => {
      enter.onfinish = null;
    };
  }, [slide]);

  return { track, current, leaving: slide?.leaving ?? [] };
}
