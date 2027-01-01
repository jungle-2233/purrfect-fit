import { useEffect, useRef, useState } from "react";
import { fetchClothStatus, type ClothStatus } from "@/components/dog-3d/productClothes";
import { nextAskIn, takeDue, type Asks } from "./readyOutfits";

/**
 * 상품마다 입혀 볼 수 있는지. 아직 모르는 상품은 비어 있다. 아직 입혀 볼 수 없는 옷은 몇 번 더 묻는다.
 * @param productIds 지금 알아야 하는 상품. 빠진 상품은 묻지 않고, 다시 들어오면 이어서 묻는다
 * @param answer 답변이 바뀌면 묻는 횟수를 처음부터 센다
 */
export function useClothStatus(productIds: string[], answer: unknown): Record<string, ClothStatus | undefined> {
  const [statuses, setStatuses] = useState<Record<string, ClothStatus>>({});
  const asks = useRef<{ answer: unknown; map: Asks }>({ answer, map: new Map() });
  const wanted = [...new Set(productIds)].sort().join();

  useEffect(() => {
    if (asks.current.answer !== answer) asks.current = { answer, map: new Map() };
    if (!wanted) return;
    const { map } = asks.current;
    const ids = wanted.split(",");
    let timer: ReturnType<typeof setTimeout>;
    const ask = () => {
      for (const id of takeDue(ids, map, Date.now())) {
        // 스크롤로 빠진 뒤에 온 답도 저장한다. 버리면 다음 차례까지 모르는 상태로 남는다
        void fetchClothStatus(id).then((status) => {
          if (status === "ready") map.set(id, { count: 0, at: Infinity });
          if (status) setStatuses((now) => ({ ...now, [id]: status }));
        });
      }
      const wait = nextAskIn(ids, map, Date.now());
      if (wait !== null) timer = setTimeout(ask, wait);
    };
    ask();
    return () => clearTimeout(timer);
  }, [wanted, answer]);

  return statuses;
}
