import { useLayoutEffect, useRef } from "react";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

/** 눈에 보이는 칸 하나를 점선이 지나가는 시간(ms). 목록 길이와 상관없이 같은 빠르기로 내려간다. */
const VIEW_TIME = 900;
const MIN_TIME = 500;
/** 위쪽 점선과 이름표만 먼저 보여 주는 시간. 사진이 늦으면 PHOTO_WAIT까지 기다린다. */
const FIRST_LOOK = 120;
const PHOTO_WAIT = 300;
/** 둥근 모서리(26px)가 들어가는 위·아래 점선의 높이 */
const EDGE = 27;
/** 상품은 점선보다 상자 안쪽 여백만큼 늦게 드러나서 점선을 덮지 않는다 */
const PADDING = 10;

const SHADOW = 20;
/** 위에서 y까지만 보이게 가린다. 카드 크기와 자리는 바뀌지 않는다. */
const showTo = (y: number) => ({
  clipPath: `inset(-${SHADOW}px -${SHADOW}px calc(100% - ${y}px) -${SHADOW}px)`,
});
/** 아래쪽 점선만 남겨 y 자리에 놓는다 */
const bottomLineAt = (y: number) => ({
  visibility: "visible",
  clipPath: `inset(calc(100% - ${EDGE}px) 0 0 0)`,
  // transform으로 옮기면 상품을 가리는 clip-path와 한 프레임 어긋난다
  top: `calc(${y}px - 100%)`,
  bottom: `calc(100% - ${y}px)`,
});

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function photosReady(area: HTMLElement) {
  const photos = Array.from(area.querySelectorAll("img"), (photo) => photo.decode().catch(() => {}));
  return Promise.race([Promise.all(photos), wait(PHOTO_WAIT)]);
}

/** 상품이 보이는 칸의 위쪽 자리와 높이. 넓은 화면에서는 안에서 스크롤되는 칸, 좁은 화면에서는 창이다. */
function viewOf(element: HTMLElement) {
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (getComputedStyle(box).overflowY === "auto") {
      return { top: box.getBoundingClientRect().top, height: Math.min(box.clientHeight, innerHeight) };
    }
  }
  return { top: 0, height: innerHeight };
}

/**
 * 점선 상자를 위에서 아래로 한 번 펼친다. 상자가 화면 밖에 있으면 접힌 채로 기다렸다가 보일 때 펼친다.
 * 자리는 처음부터 끝까지 다 차지하고 있어서 아래 내용이 밀려 움직이지 않는다.
 */
export function useUnfold(unfolds: boolean) {
  const reducedMotion = usePrefersReducedMotion();
  const startsFolded = useRef(unfolds && !reducedMotion);
  /** 상자 안의 상품 */
  const content = useRef<HTMLDivElement>(null);
  /** 위쪽과 양옆 점선 */
  const frame = useRef<HTMLDivElement>(null);
  /** 내려가는 아래쪽 점선 */
  const bottomLine = useRef<HTMLDivElement>(null);
  /** 상자 아래에 이어지는 내용 */
  const rest = useRef<HTMLDivElement>(null);
  /** 이만큼 보이면 펼치기 시작한다 */
  const trigger = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const box = content.current;
    const sides = frame.current;
    const line = bottomLine.current;
    const below = rest.current;
    if (!startsFolded.current || !box || !sides || !line || !below || !trigger.current) return;

    const running: Animation[] = [];
    let isStopped = false;
    const run = (element: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) => {
      const animation = element.animate(frames, options);
      running.push(animation);
      return animation;
    };
    const hold = (element: HTMLElement, y: number) => {
      const animation = run(element, [showTo(y), showTo(y)], { duration: 1 });
      animation.pause();
      return animation;
    };
    const folded = [hold(box, 0), hold(sides, EDGE), hold(below, -SHADOW)];

    const unfold = () => {
      const view = viewOf(box);
      const { top, height } = box.getBoundingClientRect();
      const start = Math.min(Math.max(EDGE, view.top - top), height - EDGE);
      const distance = Math.min(height - start, view.height);
      const end = start + distance;
      const duration = Math.max(MIN_TIME, (VIEW_TIME * distance) / view.height);
      const left = Math.max(0, view.height - distance);

      run(box, [showTo(start - PADDING), showTo(end - PADDING)], { duration });
      run(line, [bottomLineAt(start), bottomLineAt(end)], { duration });
      // 양옆 점선은 아래쪽 점선의 둥근 모서리 위까지만 자란다
      const sideStart = Math.max(EDGE, start - EDGE);
      const turn = Math.min(1, (sideStart + EDGE - start) / distance);
      run(
        sides,
        [
          showTo(sideStart),
          { ...showTo(sideStart), offset: turn },
          showTo(Math.max(sideStart, end - EDGE)),
        ],
        { duration },
      );
      // 상자가 화면보다 짧으면 그 아래 내용도 같은 빠르기로 이어서 드러난다
      run(below, [showTo(-SHADOW), showTo(left)], {
        delay: duration,
        duration: (VIEW_TIME * left) / view.height,
        fill: "backwards",
      });
      folded.forEach((animation) => animation.cancel());
    };

    const observer = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      await Promise.all([photosReady(box), wait(FIRST_LOOK)]);
      if (!isStopped) unfold();
    });
    observer.observe(trigger.current);

    return () => {
      isStopped = true;
      observer.disconnect();
      running.forEach((animation) => animation.cancel());
    };
  }, []);

  return { content, frame, bottomLine, rest, trigger };
}
