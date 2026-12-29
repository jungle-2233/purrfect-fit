import { useEffect, useRef, useState } from "react";

const ARROW_SPACE = 64; // 화살표에 가려지는 폭. 이만큼 덜 넘겨서 건너뛰는 칸이 없게 한다

/**
 * 가로로 넘치는 목록을 화살표로 한 화면씩 넘긴다.
 * @param count 목록의 칸 수. 바뀌면 넘길 것이 있는지 다시 살핀다
 */
export function useSideScroll(count: number) {
  const listRef = useRef<HTMLUListElement>(null);
  const [canGo, setCanGo] = useState({ back: false, next: false });

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const look = () => {
      const back = list.scrollLeft > 1;
      const next = list.scrollLeft + list.clientWidth < list.scrollWidth - 1;
      setCanGo((now) => (now.back === back && now.next === next ? now : { back, next }));
    };
    const resized = new ResizeObserver(look); // 처음 볼 때도 한 번 부른다
    resized.observe(list);
    list.addEventListener("scroll", look, { passive: true });
    return () => {
      resized.disconnect();
      list.removeEventListener("scroll", look);
    };
  }, [count]);

  const go = (direction: -1 | 1) => {
    const list = listRef.current;
    list?.scrollBy({ left: direction * (list.clientWidth - 2 * ARROW_SPACE) });
  };

  return { listRef, canGo, go };
}
