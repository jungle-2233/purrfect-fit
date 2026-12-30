import { useEffect, useState } from "react";
import { fetchClothStatus, type ClothStatus } from "./api";

const ASK_AGAIN_MS = 15_000; // 만드는 중이거나 확인하지 못한 옷을 다시 묻는 간격

/** 상품마다 입혀 볼 수 있는지. 아직 모르는 상품은 비어 있다. 만드는 중인 옷은 다 만들어질 때까지 다시 묻는다. */
export function useClothStatus(productIds: string[]): Record<string, ClothStatus | undefined> {
  const [statuses, setStatuses] = useState<Record<string, ClothStatus>>({});
  const wanted = [...new Set(productIds)].join();

  useEffect(() => {
    if (!wanted) return;
    let ignore = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async (ids: string[]) => {
      const found = await Promise.all(ids.map(async (id) => [id, await fetchClothStatus(id)] as const));
      if (ignore) return;
      const known = found.flatMap(([id, status]) => (status ? [[id, status] as const] : []));
      setStatuses((now) => ({ ...now, ...Object.fromEntries(known) }));
      const rest = found.flatMap(([id, status]) => (status === "making" || status === null ? [id] : []));
      if (rest.length) timer = setTimeout(() => void ask(rest), ASK_AGAIN_MS);
    };
    void ask(wanted.split(","));
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [wanted]);

  return statuses;
}
