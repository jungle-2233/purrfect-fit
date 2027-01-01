import { useEffect, useRef, useState } from "react";
import type { PurchaseProduct } from "@/entities/product/api";
import { fetchProducts } from "@/entities/product/useProducts";

/** null은 사라졌거나 살 수 없는 상품 */
type Entry = PurchaseProduct | null | "failed";

/**
 * 고른 상품의 상세 정보를 하나씩 조회한다. 받은 상품은 다시 묻지 않고, 한 상품이 실패해도 나머지는 쓸 수 있다.
 * @param answer 답변이 바뀌면 가격과 재고를 새로 받는다
 */
export function useBagProducts(ids: string[], answer: unknown) {
  const [cache, setCache] = useState<{ answer: unknown; entries: Record<string, Entry | undefined> }>({ answer, entries: {} });
  const asked = useRef({ answer, ids: new Set<string>() });
  const entries = cache.answer === answer ? cache.entries : {};
  const wanted = [...new Set(ids)].filter(id => entries[id] === undefined).join();

  useEffect(() => {
    if (asked.current.answer !== answer) asked.current = { answer, ids: new Set() };
    const request = asked.current;
    for (const id of wanted ? wanted.split(",") : []) {
      if (request.ids.has(id)) continue;
      request.ids.add(id);
      const save = (entry: Entry) => {
        if (asked.current !== request) return;
        setCache(now => ({ answer, entries: { ...(now.answer === answer ? now.entries : {}), [id]: entry } }));
      };
      fetchProducts([id]).then(([product]) => save(product ?? null), () => save("failed"));
    }
  }, [wanted, answer]);

  return {
    get: (id: string) => {
      const entry = entries[id];
      return entry === "failed" ? undefined : entry;
    },
    isLoading: (id: string) => entries[id] === undefined,
    hasFailed: (id: string) => entries[id] === "failed",
    /** 이 상품들만 다시 조회한다 */
    reload(targets: string[]) {
      targets.forEach(id => asked.current.ids.delete(id));
      setCache(now => ({ ...now, entries: Object.fromEntries(Object.entries(now.entries).filter(([id]) => !targets.includes(id))) }));
    },
  };
}
