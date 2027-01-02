"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { fetchNearbyPlaces } from "../api";
import { useNearbyCenter } from "../hooks/useNearbyCenter";
import { distanceLabel, mapLink, nearbyPath, type Place, type SearchCenter } from "../places";
import { MapPanel } from "./MapPanel";

const SHOWN = 5;
const pill = "inline-flex min-h-11 items-center rounded-full border border-surface-border bg-white px-4 text-[14px] font-bold text-brand hover:bg-surface";

/** 다른 화면 안에 펼치는 주변 동물병원 지도. 좁은 자리에서는 지도 아래에 목록이 온다. 가까운 몇 곳만 보여 주고 나머지는 내 주변에서 본다. */
export function HospitalFinder() {
  const { center, locating, locate } = useNearbyCenter();
  const [only24Hours, setOnly24Hours] = useState(false);
  const [openNow, setOpenNow] = useState(false);
  const path = nearbyPath(center, "hospital", only24Hours, openNow);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  const isMine = center.label === "현재 위치";

  return (
    <section aria-label="주변 동물병원" className="@container rounded-[22px] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 ref={title} tabIndex={-1} className="text-[18px] font-bold tracking-[-0.02em] outline-none">주변 동물병원</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={only24Hours} onClick={() => setOnly24Hours(!only24Hours)} className={`cursor-pointer aria-pressed:bg-brand aria-pressed:text-white ${pill}`}>24시간</button>
          <button type="button" aria-pressed={openNow} onClick={() => setOpenNow(!openNow)} className={`cursor-pointer aria-pressed:bg-brand aria-pressed:text-white ${pill}`}>지금 운영 중</button>
        </div>
      </div>
      {locating ? <p role="status" className="mt-3 text-[14px] break-keep text-foreground-muted">내 위치를 확인하고 있어요. 브라우저가 물어보면 허용해 주세요.</p> : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 text-[14px] break-keep text-foreground-muted">
            <p role="status">{isMine ? "내 위치에서 가까운 순서예요." : `내 위치를 확인하지 못해서 ${center.label} 주변을 보여 드려요.`}</p>
            {!isMine && <button type="button" onClick={() => void locate()} className="min-h-11 cursor-pointer font-bold text-brand underline">내 위치로 다시 찾기</button>}
          </div>
          <Hospitals key={path} path={path} center={center} />
        </>
      )}
      <p className="mt-4 text-[13px] break-keep text-foreground-muted">운영시간이 다를 수 있으니 가기 전에 전화로 확인해 주세요. <Link href="/nearby" className="font-bold text-brand underline">내 주변에서 더 찾기</Link></p>
    </section>
  );
}

function Hospitals({ path, center }: { path: string; center: SearchCenter }) {
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [isFailed, setIsFailed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchNearbyPlaces(path, controller.signal)
      .then((found) => !controller.signal.aborted && setPlaces(found.slice(0, SHOWN)))
      .catch(() => !controller.signal.aborted && setIsFailed(true));
    return () => controller.abort();
  }, [path]);

  if (isFailed) return <p role="alert" className="mt-3 text-[15px]">병원을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.</p>;
  if (!places) return <p role="status" className="mt-3 text-[15px] text-foreground-muted">병원을 찾고 있어요.</p>;
  if (places.length === 0) return <p role="status" className="mt-3 text-[15px] break-keep">3km 안에서 조건에 맞는 병원을 찾지 못했어요.</p>;
  return (
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-4 @xl:grid-cols-2">
      <div className="md:h-[340px]"><MapPanel category="hospital" center={center} places={places} selected={selected} onSelect={setSelected} onReset={() => setSelected(null)} /></div>
      <ol className="flex flex-col divide-y divide-surface-border @xl:max-h-[340px] @xl:overflow-y-auto">
        {places.map((place, index) => (
          <li key={place.placeId} className="py-3 first:pt-0">
            <button type="button" aria-pressed={selected === index} onClick={() => setSelected(index)} className="flex w-full cursor-pointer items-start gap-2.5 text-left">
              <span className={`grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-bold ${selected === index ? "bg-brand text-white" : "bg-surface-muted text-brand"}`}>{index + 1}</span>
              <span className="min-w-0 flex-1 text-[13px] text-foreground-muted">
                <b className="block text-[15px] wrap-anywhere text-foreground">{place.name}</b>
                {distanceLabel(place.distanceMeters)} · {place.is24Hours ? "24시간 운영" : place.hoursNote || "운영시간 확인 필요"}
              </span>
            </button>
            <div className="mt-2 flex flex-wrap gap-2 pl-[38px]">
              {place.phone && <a href={`tel:${place.phone}`} aria-label={`${place.name} 전화하기`} className={pill}>전화하기</a>}
              <a href={mapLink(place)} target="_blank" rel="noopener noreferrer" aria-label={`${place.name} 길찾기 (새 창)`} className={pill}>길찾기</a>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
