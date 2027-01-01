import { useEffect, useState } from "react";
import { fetchClothStatus, type ClothStatus } from "@/components/dog-3d/productClothes";
import { askAgainMs } from "./readyOutfits";

/** 상품마다 입혀 볼 수 있는지. 아직 모르는 상품은 비어 있다. 아직 입혀 볼 수 없는 옷은 몇 번 더 묻는다. */
export function useClothStatus(productIds: string[]): Record<string, ClothStatus | undefined> {
  const [statuses, setStatuses] = useState<Record<string, ClothStatus>>({});
  const wanted = [...new Set(productIds)].join();

  useEffect(() => {
    if (!wanted) return;
    let ignore = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async (ids: string[], asked: number) => {
      const found = await Promise.all(ids.map(async (id) => [id, await fetchClothStatus(id)] as const));
      if (ignore) return;
      const known = found.flatMap(([id, status]) => (status ? [[id, status] as const] : []));
      setStatuses((now) => ({ ...now, ...Object.fromEntries(known) }));
      // 없다고 나와도 아직 만들기 시작하지 않은 것일 수 있어 함께 다시 묻는다
      const rest = found.flatMap(([id, status]) => (status === "ready" ? [] : [id]));
      const wait = askAgainMs(asked);
      if (rest.length && wait !== null) timer = setTimeout(() => void ask(rest, asked + 1), wait);
    };
    void ask(wanted.split(","), 1);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [wanted]);

  return statuses;
}
