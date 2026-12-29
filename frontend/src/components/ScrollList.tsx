import { useEffect, useRef, useState, type ComponentProps } from "react";

const ROW_PADDING = 16; // 행의 아래 여백만 가려졌을 때는 다 보인 것으로 친다
const FADE = 32; // globals.css의 .scroll-fade가 위아래로 흐리는 높이

function hiddenRows(list: HTMLUListElement) {
  const bottom = list.getBoundingClientRect().bottom + ROW_PADDING;
  return [...list.children].filter(row => row.getBoundingClientRect().bottom > bottom);
}

/** 상품 목록. scroll이면 넓은 화면에서 목록만 스크롤하고, 아래에 남은 상품 수를 알려 준다. 높이는 감싸는 쪽에서 정한다. */
export function ScrollList({ scroll = true, className = "", children, ...props }: ComponentProps<"ul"> & { scroll?: boolean }) {
  const ref = useRef<HTMLUListElement>(null);
  const [hidden, setHidden] = useState(0);

  useEffect(() => {
    const list = ref.current;
    if (!scroll || !list) return;
    const look = () => setHidden(hiddenRows(list).length);
    const resized = new ResizeObserver(look); // 처음 볼 때도 한 번 부른다
    resized.observe(list);
    for (const row of list.children) resized.observe(row);
    list.addEventListener("scroll", look, { passive: true });
    return () => {
      resized.disconnect();
      list.removeEventListener("scroll", look);
    };
  }, [scroll, children]);

  function showMore() {
    const list = ref.current;
    if (!list) return;
    // 끝에 닿으면 버튼이 사라지므로 포커스를 새로 보일 상품으로 옮겨 둔다.
    const next = hiddenRows(list)[0]?.querySelector<HTMLElement>("a, button:enabled, input:enabled") ?? list;
    next.focus({ preventScroll: true });
    list.scrollBy({ top: list.clientHeight - 2 * FADE });
  }

  return (
    <div className={scroll ? "relative lg:flex lg:min-h-0 lg:flex-col" : undefined}>
      <ul {...props} ref={ref}
        className={`${className} ${scroll ? "scroll-fade scroll-smooth motion-reduce:scroll-auto lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain" : ""}`}>
        {children}
      </ul>
      {hidden > 0 && (
        <button type="button" onClick={showMore}
          className="absolute bottom-3 left-1/2 min-h-11 -translate-x-1/2 rounded-full bg-brand px-5 text-sm font-bold whitespace-nowrap text-white tabular-nums shadow-[0_6px_16px_rgba(74,47,39,0.2)] hover:bg-brand-hover">
          상품 {hidden}개 더 보기 <span aria-hidden="true">↓</span>
        </button>
      )}
    </div>
  );
}
