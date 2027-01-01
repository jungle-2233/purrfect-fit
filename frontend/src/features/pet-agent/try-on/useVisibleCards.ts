import { createContext, useCallback, useRef, useState } from "react";

/** 상품 카드가 자기 자리를 알리는 ref. 카드에는 data-product-id가 있어야 한다. */
export const CardWatch = createContext<((node: HTMLElement | null) => (() => void) | undefined) | undefined>(undefined);

/** 지금 화면에 보이는 카드의 상품. 스크롤 밖, 다른 탭, 접힌 묶음의 카드는 빠진다. */
export function useVisibleCards() {
  const [visible, setVisible] = useState<ReadonlySet<Element>>(new Set());
  const observer = useRef<IntersectionObserver>(null);
  const watch = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const show = (changes: { target: Element; isIntersecting: boolean }[]) => setVisible(now => {
      const next = new Set(now);
      changes.forEach(({ target, isIntersecting }) => next[isIntersecting ? "add" : "delete"](target));
      return next;
    });
    observer.current ??= new IntersectionObserver(show);
    observer.current.observe(node);
    return () => {
      observer.current?.unobserve(node);
      show([{ target: node, isIntersecting: false }]);
    };
  }, []);
  const ids = new Set([...visible].map(node => (node as HTMLElement).dataset.productId));
  return { ids, watch };
}
