import { useEffect, useState } from "react";
import { clearInvalidReviews, loadPreview, places, readReview, storageKey } from "../samples";
import type { Entry, Kind } from "../types";

export function useReviewPreview(kind: Kind) {
  const [data, setData] = useState<ReturnType<typeof loadPreview> | null>(null);
  const [notice, setNotice] = useState("");
  const [posted, setPosted] = useState(false);

  function refresh() {
    setData(loadPreview());
    setNotice("");
  }

  useEffect(() => {
    function sync() {
      refresh();
      setPosted(false);
    }
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, []);

  function save(rating: number, body: string) {
    try {
      const previous = readReview(kind);
      if (!previous) {
        const row: Entry = {
          kind, name: "콩이", service: places[kind].service, mine: true, rating, body,
          date: new Date().toLocaleDateString("sv-SE").replaceAll("-", "."),
        };
        localStorage.setItem(storageKey(kind), JSON.stringify(row));
      }
      refresh();
      setPosted(!previous);
    } catch {
      setNotice("후기를 저장하지 못했어요. 브라우저 저장 설정을 확인해 주세요.");
    }
  }

  function reset() {
    const failed = data?.failed ?? [];
    const message = failed.length
      ? "손상된 미리보기 후기만 지울까요? 정상적으로 저장된 후기는 유지됩니다."
      : "직접 입력한 미리보기 후기를 모두 지울까요?";
    if (!window.confirm(message)) return;
    try {
      if (failed.length) {
        clearInvalidReviews(failed);
      } else {
        localStorage.removeItem(storageKey("grooming"));
        localStorage.removeItem(storageKey("hotel"));
      }
      refresh();
      setPosted(false);
    } catch {
      refresh();
      setNotice("초기화하지 못했어요. 브라우저 저장 설정을 확인해 주세요.");
    }
  }

  return {
    saved: data?.saved ?? [], failed: data?.failed ?? [], ready: data !== null,
    posted, notice, save, reset, retry: refresh,
  };
}
