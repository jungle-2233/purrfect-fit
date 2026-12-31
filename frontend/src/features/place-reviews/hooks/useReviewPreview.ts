import { useEffect, useState } from "react";
import { clearInvalidReviews, loadPreview, readReview } from "@/entities/place-review/previewStorage";
import { places, storageKey } from "../samples";
import type { Entry, Kind } from "../types";

export function useReviewPreview(kind: Kind) {
  const [data, setData] = useState<ReturnType<typeof loadPreview> | null>(null);
  const [notice, setNotice] = useState("");
  const [posted, setPosted] = useState(false);

  function refresh() {
    setData(loadPreview(storageKey));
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
      const previous = readReview(storageKey(kind), kind);
      if (previous.status === "invalid" || previous.status === "unavailable") {
        refresh();
        return;
      }
      if (previous.status === "empty") {
        const row: Entry = {
          kind, name: "콩이", service: places[kind].service, mine: true, rating, body,
          date: new Date().toLocaleDateString("sv-SE").replaceAll("-", "."),
        };
        localStorage.setItem(storageKey(kind), JSON.stringify(row));
      }
      refresh();
      setPosted(previous.status === "empty");
    } catch {
      setNotice("후기를 저장하지 못했어요. 브라우저 저장 설정을 확인해 주세요.");
    }
  }

  function reset() {
    if (!data || data.resetMode === "none") return;
    const failed = data.invalid;
    const message = failed.length
      ? "손상된 미리보기 후기만 지울까요? 정상적으로 저장된 후기는 유지됩니다."
      : "직접 입력한 미리보기 후기를 모두 지울까요?";
    if (!window.confirm(message)) return;
    try {
      if (failed.length) {
        clearInvalidReviews(failed, storageKey);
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
    saved: data?.saved.map(row => ({
      ...row, service: places[row.kind].service, name: "콩이", mine: true,
    })) ?? [],
    invalid: data?.invalid ?? [], unavailable: data?.unavailable ?? [],
    resetMode: data?.resetMode ?? "none", ready: data !== null,
    posted, notice, save, reset, retry: refresh,
  };
}
