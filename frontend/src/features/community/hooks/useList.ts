import { useEffect, useState } from "react";

/** 목록을 불러오고, 새로 저장하면 돌려받은 목록으로 바꾼다. load는 화면이 바뀌어도 같은 함수여야 한다. */
export function useList<T>(load: () => Promise<T[]>) {
  const [items, setItems] = useState<T[] | null>(null);
  const [isFailed, setIsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false;
    load()
      .then((loaded) => {
        if (!ignore) setItems(loaded);
      })
      .catch((error: unknown) => {
        console.error("커뮤니티 목록을 불러오지 못했어요.", error);
        if (!ignore) setIsFailed(true);
      });
    return () => {
      ignore = true;
    };
  }, [load, attempt]);

  function retry() {
    setIsFailed(false);
    setAttempt((count) => count + 1);
  }

  return { items, isFailed, setItems, retry };
}
