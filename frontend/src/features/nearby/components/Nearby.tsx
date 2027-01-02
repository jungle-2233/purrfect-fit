"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PlaceHeart } from "./PlaceHeart";
import "./explore.css";
import { fetchNearbyPlaces } from "../api";
import { categories, categoryLabels, distanceLabel, mapLink, nearbyPath, matchesPlaceName, restoreSelection } from "../places";
import { quotePath } from "../quote";
import type { Category, Place, SearchCenter, NearbySnapshot } from "../places";
import { useNearbyCenter } from "../hooks/useNearbyCenter";
import { LocationSearch } from "./LocationSearch";
import { useNearbyHistory } from "./NearbyHistory";
import { MapPanel } from "./MapPanel";

export function Nearby() {
  const { snapshot, remember } = useNearbyHistory();
  const [initial] = useState(snapshot);
  const { center, locating, message, locate, choose } = useNearbyCenter(initial?.center);
  const [filter, setFilter] = useState(initial?.filter ?? "");
  const [category, setCategory] = useState<Category>(initial?.category ?? "all");
  const [only24Hours, setOnly24Hours] = useState(initial?.only24Hours ?? false);
  const [openNow, setOpenNow] = useState(initial?.openNow ?? false);
  const path = nearbyPath(center, category, only24Hours, openNow);
  const [restorePath, setRestorePath] = useState<string | null>(initial ? path : null);
  // 직접 조건을 바꾼 뒤에는 이전 선택을 다시 적용하지 않는다.
  if (restorePath && (restorePath !== path || filter !== (initial?.filter ?? ""))) setRestorePath(null);
  return (
    <div className="explore">
      <div className="explore-search">
        <h1 className="sr-only">내 주변</h1>
        <LocationSearch initial={filter} onSearch={setFilter} onChoose={choose} />
        <div className="area"><strong><svg width="16" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 23S3 14 3 9a9 9 0 1 1 18 0c0 5-9 14-9 14Z"/><circle cx="12" cy="9" r="3" fill="white"/></svg>{center.label} 주변</strong><span>반경 3km · 거리순</span></div>
      {category === "hospital" && (
        <fieldset className="mb-4 flex flex-wrap gap-4 text-sm font-semibold text-brand">
          <legend className="sr-only">병원 운영시간</legend>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={only24Hours} onChange={(e) => setOnly24Hours(e.target.checked)} />
            24시간
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={openNow} onChange={(e) => setOpenNow(e.target.checked)} />
            지금 운영 중
          </label>
        </fieldset>
      )}
      {message && <p role="status" className="mb-3 text-sm text-brand">{message}</p>}
      </div>
      <div className="kinds">
        {categories.map(kind => kind !== "all" && <button key={kind} data-kind={kind} aria-pressed={category === kind}
          onClick={() => setCategory(category === kind ? "all" : kind)}>{categoryLabels[kind]}</button>)}
      </div>
      <button className="gps" aria-label="내 위치" title="내 위치" disabled={locating} onClick={() => { void locate(); }}>
        {locating ? "…" : <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/></svg>}
      </button>
      <Results key={JSON.stringify([path, filter, center.label])} filter={filter} path={path} center={center} category={category}
        initial={restorePath === path ? initial : null}
        remember={(placeId, scrollTop) => remember({ filter, center, category, only24Hours, openNow, placeId, scrollTop })}
      />
      <p className="source mt-4 text-xs leading-5 text-foreground-muted">
        <a className="underline underline-offset-2" href="https://www.data.go.kr/data/15111389/fileData.do"
          target="_blank" rel="noopener noreferrer">한국문화정보원 공공데이터</a> (2025. 3. 24.) 중 일부예요. 사진은 예시입니다. 방문 전 영업 여부를 전화로 확인해 주세요.
      </p>
    </div>
  );
}

type ResultsProps = {
  filter: string;
  path: string;
  center: SearchCenter;
  category: Category;
  initial: NearbySnapshot | null;
  remember: (placeId: string, scrollTop: number) => void;
};

function Results({ filter, path, center, category, initial, remember }: ResultsProps) {
  const [places, setPlaces] = useState<(Place & { isDemo: boolean; trialAvailable: boolean })[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [selected, setSelected] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetchNearbyPlaces(path, controller.signal).then((results) => {
      if (controller.signal.aborted) return;
      const visible = results.filter(place => matchesPlaceName(place.name, filter));
      setSelected(restoreSelection(visible, initial?.placeId));
      setPlaces(visible);
      setStatus("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setStatus("error");
    });
    return () => controller.abort();
  }, [path, attempt, initial, filter]);

  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    if (status === "ready" && initial && list.current) list.current.scrollTop = initial.scrollTop;
  }, [status, initial]);

  const selectPin = useCallback((index: number) => {
    setSelected(index);
    const panel = list.current;
    const item = panel?.children[index];
    if (panel && item) {
      panel.scrollTop += item.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    }
  }, []);

  return (
    <div className="explore-results">
      {status === "ready" ? (
        <MapPanel category={category} center={center} places={places} selected={selected} onSelect={selectPin} onReset={() => setSelected(null)} />
      ) : (
        <div className="grid min-h-56 place-content-center gap-3 rounded-3xl bg-surface p-5 text-center">
          <p role="status">{status === "loading" ? "업체를 불러오고 있어요" :
            "업체 정보를 불러오지 못했어요"}</p>
          {status === "error" && <button type="button" className="font-bold text-brand"
            onClick={() => { setStatus("loading"); setAttempt((n) => n + 1); }}>다시 시도</button>}
        </div>
      )}
      <section aria-label="거리순 업체 목록" className="flex h-[42svh] min-h-64 flex-col overflow-hidden rounded-3xl border border-surface-border bg-surface md:col-start-1 md:row-start-1 md:h-full">
        <h2 className="flex items-center justify-between border-b border-surface-border px-5 py-4">
          <span aria-live="polite" className="font-bold">
            {categoryLabels[category]}{status === "ready" && ` ${places.length}곳`}
          </span>
          <span className="text-xs text-foreground-muted">{center.label} 반경 3km · 인접 지역 포함</span>
        </h2>
        <ol ref={list} className="min-h-0 flex-1 divide-y divide-surface-border overflow-y-auto">
          {status === "ready" && !places.length && <li className="p-5 text-sm">주변에 일치하는 업체가 없어요. 검색어나 업종을 변경해 주세요.</li>}
          {places.map((place, i) => {
            const active = i === selected;
            const rememberList = () => remember(place.placeId, list.current?.scrollTop ?? 0);
            return (
              <li key={place.placeId} className={active ? "bg-white" : "hover:bg-white/70"}>
                <button type="button" aria-pressed={active} onClick={() => setSelected(active ? null : i)}
                  className="flex w-full items-start gap-3 px-4 py-4 text-left focus-visible:outline-offset-[-3px]">
                  <span className="portrait" aria-label="반려견 예시 이미지" role="img" style={{backgroundImage: "url(/groom/" + ["teddy","baby","bear","poodle","bob","bun","lamb"][i % 7] + ".webp)"}}/>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-xs font-medium text-safe">{place.categories.map((code) => categoryLabels[code]).join(" · ")}</span>
                    <strong className="break-words leading-snug">{place.name}</strong>
                    <span className="text-sm font-medium"><span className="text-orange-600">●</span> {distanceLabel(place.distanceMeters)}</span>
                    {place.categories.includes("hospital") && (
                      <span className="text-xs text-brand">
                        {place.is24Hours ? "24시간 운영" : place.hoursNote || "운영시간 확인 필요"}
                      </span>
                    )}
                    <span className="text-[13px] text-foreground-muted">{place.address}</span>
                  </span>

                </button>
                {active && <div className="save-place"><PlaceHeart place={place} /></div>}
                {active && (
                  <div className="flex flex-wrap items-center gap-2 px-4 pb-4 pl-15 text-sm font-semibold text-brand">
                    <Link onNavigate={rememberList} href={`/nearby/${place.placeId}`} className="rounded-full bg-brand px-4 py-2 text-white hover:bg-brand-hover">상세 보기</Link>
                    {place.phone && <a href={"tel:" + place.phone} className="rounded-full bg-surface-muted px-3 py-2">{place.phone}</a>}
                    <a href={mapLink(place)} target="_blank" rel="noopener noreferrer"
                      className="rounded-full bg-surface-muted px-4 py-2">길찾기 ↗</a>
                    {(place.trialAvailable || (place.isDemo && !place.categories.includes("hospital"))) && (
                      <Link onNavigate={rememberList} href={quotePath(place.placeId, category === "hotel")}
                        className="rounded-full bg-surface-muted px-3 py-2 hover:bg-white">{place.categories.includes("hospital") ? "진료 예약" : "맞춤 견적"}</Link>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
