/** 경계선이 눈에 보이는 칸을 지나는 시간(ms) */
const PUSH_TIME = 900;
/** 밀려나는 상품 윗줄과 점선 사이 간격(px) */
const GAP = 12;
/** 새 화면은 점선보다 이만큼 더 보인다. 점선에 걸친 이름표가 잘리지 않게 한다. */
const LABEL_ROOM = 10;
/** 상자 안쪽 여백. 상품이 점선을 덮지 않게 이만큼 늦게 드러난다. */
const PADDING = 10;
/** 둥근 모서리(26px)가 들어가는 위·아래 점선의 높이 */
const EDGE = 27;
const SHADOW = 20;

/** 추천 후보 상자의 부분을 찾는 이름. UnfoldingBox가 붙인다. */
export const BOX_PART = {
  box: { "data-push": "box" },
  sides: { "data-push": "sides" },
  bottomLine: { "data-push": "bottom-line" },
  content: { "data-push": "content" },
};

const showTo = (y: number) => `inset(-${SHADOW}px -${SHADOW}px calc(100% - ${y}px) -${SHADOW}px)`;

/** 칸에서 지금 눈에 보이는 위아래 범위 */
function visibleRange(pane: HTMLElement) {
  const { top, bottom } = pane.getBoundingClientRect();
  return { top: Math.max(top, 0), bottom: Math.min(bottom, innerHeight) };
}

/** 원래 상품 가운데 눈에 보이는 첫 줄의 위쪽 */
function firstVisibleRow(outgoing: HTMLElement, viewTop: number) {
  const cards = Array.from(outgoing.querySelectorAll("article"), (card) => card.getBoundingClientRect());
  const row = cards.find((card) => card.bottom > viewTop);
  return row?.top ?? (outgoing.querySelector("p") ?? outgoing).getBoundingClientRect().top;
}

/** 새 화면을 경계선(edge)까지만 보이고 점선 상자도 거기까지만 그린다. edge는 새 화면 맨 위에서 잰 거리다. */
function revealTo(incoming: HTMLElement, edge: number) {
  incoming.style.clipPath = showTo(edge + LABEL_ROOM);

  const part = (name: string) => incoming.querySelector<HTMLElement>(`[data-push="${name}"]`);
  const box = part("box");
  const sides = part("sides");
  const line = part("bottom-line");
  const content = part("content");
  if (!box || !sides || !line || !content) return;

  const { top, height } = box.getBoundingClientRect();
  const inBox = edge - (top - incoming.getBoundingClientRect().top);
  const lineAt = Math.min(Math.max(inBox, 0), height);
  content.style.clipPath = showTo(inBox - PADDING);
  // 양옆 점선은 아래쪽 점선의 둥근 모서리 위까지만 그린다
  sides.style.clipPath = showTo(Math.max(Math.min(lineAt, EDGE), lineAt - EDGE) - (lineAt > 0 ? 0 : SHADOW));
  line.style.visibility = lineAt > 0 ? "visible" : "hidden";
  line.style.clipPath = `inset(calc(100% - ${Math.min(lineAt, EDGE)}px) 0 0 0)`;
  line.style.transform = `translateY(calc(${lineAt}px - 100%))`;
}

/** 붙였던 스타일을 모두 떼어 원래 화면으로 돌린다 */
function clearStyles(root: HTMLElement) {
  for (const element of [root, ...root.querySelectorAll<HTMLElement>("[data-push]")]) {
    for (const name of ["clip-path", "transform", "visibility"]) element.style.removeProperty(name);
  }
}

/**
 * 경계선이 내려가면서 위로는 새 화면이 드러나고, 원래 상품(outgoing)은 같은 거리만큼 아래로 밀린다.
 * 매 프레임 지금 자리를 다시 재서, 도중에 스크롤하거나 내용이 바뀌어도 간격이 그대로다.
 */
export function createPush(pane: HTMLElement, incoming: HTMLElement, outgoing: HTMLElement) {
  let frame = 0;

  /** 지금 화면에서 원래 상품이 움직이지 않는 출발 자리 */
  const measure = () => {
    outgoing.style.removeProperty("transform");
    const view = visibleRange(pane);
    const origin = incoming.getBoundingClientRect().top;
    const row = firstVisibleRow(outgoing, view.top);
    const start = row - GAP - origin;
    // 보이는 첫 줄보다 위에 있던 상품은 내려오면서 새로 보이지 않게 가린다
    const hidden = row - SHADOW / 2 - outgoing.getBoundingClientRect().top;
    outgoing.style.clipPath = `inset(${hidden}px -${SHADOW}px -${SHADOW}px -${SHADOW}px)`;
    const end = Math.max(view.bottom - origin, start + Math.min(pane.clientHeight, innerHeight));
    return { start, end, origin };
  };

  const hold = () => revealTo(incoming, measure().start);

  const run = (onDone: () => void) => {
    const { start, end, origin } = measure();
    const paneTop = pane.getBoundingClientRect().top;
    const startedAt = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startedAt) / PUSH_TIME));
      const moved = (end - start) * progress;
      // 새 화면을 스크롤하면 원래 상품도 함께 움직인다. 페이지 스크롤은 둘 다 같이 움직이므로 뺀다.
      const scrolled =
        incoming.getBoundingClientRect().top - origin - (pane.getBoundingClientRect().top - paneTop);
      revealTo(incoming, start + moved);
      outgoing.style.transform = `translateY(${moved + scrolled}px)`;
      if (progress < 1) frame = requestAnimationFrame(step);
      else onDone();
    };
    step(startedAt);
  };

  const stop = () => {
    cancelAnimationFrame(frame);
    clearStyles(incoming);
  };

  return { hold, run, stop };
}
