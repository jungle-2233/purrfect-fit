import { useEffect, useRef, useState } from "react";
import { loadMapSdk } from "@/lib/kakaoMaps";
import { mountMap } from "../kakao";
import type { Category, PlaceInfo, Point } from "../places";

import "./pins.css";

type Props = {
  category?: Category;
  center: Point;
  places: PlaceInfo[];
  selected: number | null;
  onSelect: (index: number) => void;
  onReset: () => void;
};

export function MapPanel({ category, center, places, selected, onSelect, onReset }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const view = useRef<ReturnType<typeof mountMap> | null>(null);

  useEffect(() => {
    const container = root.current;
    if (!container) return;
    let cancelled = false;
    loadMapSdk().then((sdk) => {
      if (cancelled) return;
      view.current = mountMap(sdk, container, center, places, onSelect, category);
      setStatus("ready");
    }).catch(() => {
      if (!cancelled) setStatus("error");
    });
    return () => {
      cancelled = true;
      view.current?.dispose();
      view.current = null;
    };
  }, [attempt, center, places, onSelect, category]);

  useEffect(() => {
    if (status === "ready") view.current?.select(selected);
  }, [selected, status]);

  return (
    <section aria-label="카카오맵" className="relative isolate h-[36svh] min-h-56 overflow-hidden rounded-3xl border border-surface-border bg-surface md:h-full">
      {category && <div className="map-zoom">
        <button aria-label="확대" onClick={()=>view.current?.zoom(-1)}>+</button>
        <button aria-label="축소" onClick={()=>view.current?.zoom(1)}>−</button>
      </div>}
      <div ref={root} className="absolute inset-0" />
      {status === "ready" ? places.length > 0 && (
        <button type="button" className="shadow-pawfit-sm absolute top-3 left-3 z-10 rounded-full bg-white px-4 py-2.5 text-sm font-bold text-brand"
          onClick={() => { onReset(); view.current?.fit(); }}>
          전체 위치 보기
        </button>
      ) : (
        <div role="status" className="absolute inset-0 z-10 grid place-content-center justify-items-center gap-2 bg-surface px-5 text-center">
          {status === "loading" ? <p className="font-bold text-brand">지도를 불러오고 있어요</p> : (
            <>
              <p className="font-bold">지도를 불러오지 못했어요</p>
              <p className="text-sm text-foreground-muted">업체 위치와 연락처는 목록에서 확인할 수 있어요.</p>
              <button type="button" onClick={() => { setStatus("loading"); setAttempt((n) => n + 1); }}
                className="mt-2 rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white">다시 시도</button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
