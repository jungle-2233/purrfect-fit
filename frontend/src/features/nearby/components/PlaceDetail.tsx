"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { PawIcon } from "@/components/icons";
import { ApiError } from "@/lib/apiClient";
import { fetchDetail } from "../api";
import { rateLabel, schedule, weightLabel, type Detail, type Service } from "../detail";
import { categoryLabels, mapLink } from "../places";
import { MapPanel } from "./MapPanel";
import { TrialNotice } from "./TrialNotice";
import { PlaceHeart } from "./PlaceHeart";

const card = "min-w-0 rounded-3xl border border-surface-border bg-surface p-5 md:p-7";
const heading = "text-lg font-bold tracking-tight text-brand";
const action = "flex min-h-12 flex-1 items-center justify-center rounded-full px-4 text-sm font-bold";

export function PlaceDetail({ placeId, children }: { placeId: string; children?: React.ReactNode }) {
  const [place, setPlace] = useState<Detail>();
  const [status, setStatus] = useState<"loading" | "missing" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetchDetail(placeId, controller.signal).then((data) => {
      if (!controller.signal.aborted) setPlace(data);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      setStatus(error instanceof ApiError && [404, 422].includes(error.status) ? "missing" : "error");
    });
    return () => controller.abort();
  }, [placeId, attempt]);

  return (
    <div className="mx-auto max-w-5xl break-keep [overflow-wrap:anywhere]">
      <Link href="/nearby" className="mb-4 inline-flex items-center gap-2 py-2 text-sm font-bold text-brand">
        <span aria-hidden="true">←</span> 내 주변
      </Link>
      {place ? <Overview place={place}>{children}</Overview> : (
        <div className={card + " grid min-h-64 place-content-center gap-4 text-center"}>
          <p role="status">{status === "loading" ? "업체 정보를 불러오고 있어요" :
            status === "missing" ? "현재 공개된 업체를 찾을 수 없어요." : "업체 정보를 불러오지 못했어요."}</p>
          {status === "error" && <button className={action + " bg-brand text-white"}
            onClick={() => { setStatus("loading"); setAttempt(attempt + 1); }}>다시 시도</button>}
        </div>
      )}
    </div>
  );
}

function Overview({ place, children }: { place: Detail; children?: React.ReactNode }) {
  const points = useMemo(() => [place], [place]);
  const [focused, setFocused] = useState(false);
  const selectPin = useCallback(() => setFocused(true), []);
  const hospital = place.categories.includes("hospital");
  const demo = place.isDemo && !hospital;
  const trial = place.trialAvailable && !hospital;
  return (
    <article className="grid items-start gap-4 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:gap-6">
      <div className="grid min-w-0 gap-4">
        <section className={card}>
          <div className="relative">
            {place.imageUrl && <AssetImage src={place.imageUrl} alt={place.name + " 대표 사진"}
              loading="eager" className="mb-5 aspect-[2/1] w-full rounded-2xl object-cover" />}
            <div className={place.imageUrl ? "absolute top-3 right-3" : "float-right ml-2"}>
              <PlaceHeart place={place} />
            </div>
          </div>
          <div className="flex min-h-11 flex-wrap items-center gap-2 text-xs font-bold text-brand">
            <PawIcon className="size-5" />
            {place.categories.map((c) => <span key={c} className="rounded-full bg-surface-muted px-3 py-1">{categoryLabels[c]}</span>)}
            {hospital && place.is24Hours && <span className="rounded-full bg-safe-soft px-3 py-1 text-safe">24시간 운영</span>}
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight md:text-3xl">{place.name}</h1>
          <p className="mt-2 text-sm leading-6 text-foreground-muted">{place.address}</p>
          {place.description && <p className="mt-4 whitespace-pre-line text-sm leading-6">{place.description}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            {place.phone && <a className={action + " bg-surface-muted text-brand"} href={"tel:" + place.phone}>전화하기</a>}
            <a className={action + " bg-brand text-white hover:bg-brand-hover"} href={mapLink(place)}
              target="_blank" rel="noopener noreferrer">길찾기 ↗</a>
          </div>
          {trial && <TrialNotice />}
          {(demo || trial) && place.services.length > 0 && (
            <Link href={`/nearby/${place.placeId}/quote`}
              className={action + " mt-3 w-full bg-brand text-white hover:bg-brand-hover"}>
              {trial ? "체험 예약 견적 보기" : "맞춤 견적"}
            </Link>
          )}
          {place.phone && <p className="mt-3 text-center text-sm text-foreground-muted">{place.phone}</p>}
        </section>
        {trial && <Services place={place} />}
        <section className={card}>
          <h2 className={heading}>운영시간</h2>
          {place.hoursNote && <p className="mt-3 whitespace-pre-line text-sm leading-6">{place.hoursNote}</p>}
          {place.hours.length > 0 ? (
            <details open={!place.hoursNote} className="mt-3 text-sm">
              <summary className="cursor-pointer font-semibold text-brand">요일별 운영시간</summary>
              <dl className="mt-2 divide-y divide-surface-border">
                {schedule(place.hours).map(({ day, time, breaks }) => (
                  <div className="flex justify-between gap-3 py-2" key={day}>
                    <dt>{day}요일</dt>
                    <dd className="text-right tabular-nums">{time}
                      {breaks && <span className="block text-xs text-foreground-muted">휴게 {breaks}</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          ) : !place.hoursNote && <p className="mt-3 text-sm">{place.is24Hours ? "24시간 운영" : "운영시간 확인이 필요해요."}</p>}
          {!demo && <p className="mt-4 text-xs leading-5 text-foreground-muted">
            방문 전 {hospital ? "진료" : "영업"} 여부를 {place.phone ? "전화로 " : ""}확인해 주세요.
          </p>}
        </section>
        {demo && <Services place={place} />}
        {demo && children}
      </div>
      <aside className={card + " md:sticky md:top-24"}>
        <h2 className={heading}>오시는 길</h2>
        <div className="mt-4 md:h-80">
          <MapPanel center={place} places={points} selected={focused ? 0 : null} onSelect={selectPin}
            onReset={() => setFocused(false)} />
        </div>
        <p className="mt-4 text-sm leading-6">{place.address}</p>
      </aside>
    </article>
  );
}

function Services({ place }: { place: Detail }) {
  return <>
    {(["grooming", "hotel"] as const).map((type) => {
      const items = place.services.filter((s) => s.serviceType === type);
      if (!items.length) return null;
      return <section key={type} className={card}>
        <h2 className={heading}>{place.trialAvailable && "체험용 예시 · "}{type === "hotel" ? "객실 · 1박 요금" : "미용 메뉴"}</h2>
        {type === "hotel" && <div className="mt-2 flex gap-4 text-sm text-foreground-muted">
          {place.checkInTime && <span>입실 {place.checkInTime.slice(0, 5)}</span>}
          {place.checkOutTime && <span>퇴실 {place.checkOutTime.slice(0, 5)}</span>}
        </div>}
        <ul className="mt-3 divide-y divide-surface-border">
          {items.map((item) => <MenuItem key={item.serviceId} item={item} />)}
        </ul>
      </section>;
    })}
    {(place.requirements.length > 0 || place.cancelPolicy) && <section className={card + " grid gap-3 text-sm leading-6"}>
      {place.requirements.length > 0 && <>
        <h2 className={heading}>이용 조건</h2>
        <ul className="list-disc space-y-1 pl-5">{place.requirements.map((r, i) => <li key={i}>{r}</li>)}</ul>
      </>}
      {place.cancelPolicy && <>
        <h2 className={heading}>취소 규정</h2>
        <p className="whitespace-pre-line">{place.cancelPolicy}</p>
      </>}
    </section>}
  </>;
}

function MenuItem({ item }: { item: Service }) {
  const hotel = item.serviceType === "hotel";
  return <li className="py-3 text-sm">
    <strong className="text-base">{item.name}</strong>
    {item.description && <p className="mt-1 text-foreground-muted">{item.description}</p>}
    {item.weightPricing?.length ? item.weightPricing.map((band, index) => (
      <div key={index} className="mt-2 flex flex-wrap justify-between gap-2">
        <span>{weightLabel(band)}</span>
        <strong className="text-brand">{rateLabel(band, hotel)}</strong>
      </div>
    )) : <p className="mt-2 font-bold text-brand">{rateLabel(item, hotel)}</p>}
  </li>;
}
