import { useEffect, useRef, useState, type ReactNode } from "react";

const ROW_PADDING = 16; // 행의 아래 여백만 가려졌을 때는 다 보인 것으로 친다
const FADE = 32; // globals.css의 .scroll-fade가 위아래로 흐리는 높이

function hiddenRows(list: HTMLUListElement) {
  const bottom = list.getBoundingClientRect().bottom + ROW_PADDING;
  return [...list.children].filter(row => row.getBoundingClientRect().bottom > bottom);
}

/** 담은 상품 목록. 넓은 화면의 팝업에서는 목록만 스크롤하고, 아래에 남은 상품 수를 알려 준다. */
export function CartList({ popup, children }: { popup: boolean; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const [hidden, setHidden] = useState(0);

  useEffect(() => {
    const list = ref.current;
    if (!popup || !list) return;
    const look = () => setHidden(hiddenRows(list).length);
    const resized = new ResizeObserver(look); // 처음 볼 때도 한 번 부른다
    resized.observe(list);
    for (const row of list.children) resized.observe(row);
    list.addEventListener("scroll", look, { passive: true });
    return () => {
      resized.disconnect();
      list.removeEventListener("scroll", look);
    };
  }, [popup, children]);

  function showMore() {
    const list = ref.current;
    if (!list) return;
    // 끝에 닿으면 버튼이 사라지므로 포커스를 새로 보일 상품으로 옮겨 둔다.
    hiddenRows(list)[0]?.querySelector<HTMLElement>("a, button, input")?.focus({ preventScroll: true });
    list.scrollBy({ top: list.clientHeight - 2 * FADE });
  }

  return (
    <div className={popup ? "relative lg:flex lg:min-h-0 lg:flex-col" : undefined}>
      <ul ref={ref} aria-label="담은 상품"
        className={`space-y-3 ${popup ? "scroll-fade scroll-smooth motion-reduce:scroll-auto lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain" : ""}`}>
        {children}
      </ul>
      {hidden > 0 && (
        <button type="button" onClick={showMore}
          className="absolute bottom-3 left-1/2 min-h-11 -translate-x-1/2 rounded-full bg-brand px-5 text-sm font-bold text-white tabular-nums shadow-[0_6px_16px_rgba(74,47,39,0.2)] hover:bg-brand-hover">
          상품 {hidden}개 더 보기 <span aria-hidden="true">↓</span>
        </button>
      )}
    </div>
  );
}
