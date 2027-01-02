"use client";

import Link from "next/link";
import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { PawIcon } from "@/components/icons";
import type { QuotePrefill } from "@/lib/quotePrefill";
import { useQuoteInputs } from "../hooks/usePlaceQuote";
import { quotePath } from "../quote";
import { QuoteForm } from "./QuoteForm";

const card = "min-w-0 rounded-3xl border border-surface-border bg-surface p-5 md:p-7";

type QuoteScreenProps = { placeId: string; preferHotel: boolean; prefill: QuotePrefill };

export function QuoteScreen({ placeId, preferHotel, prefill }: QuoteScreenProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <div className="mx-auto max-w-5xl break-keep [overflow-wrap:anywhere]">
      <Link href="/nearby" className="mb-4 inline-flex py-2 text-sm font-bold text-brand">← 내 주변</Link>
      <h1 className="mb-5 text-2xl font-bold tracking-tight md:text-3xl">맞춤 견적</h1>
      <QuoteContent key={attempt} placeId={placeId} preferHotel={preferHotel} prefill={prefill} onRetry={() => setAttempt((count) => count + 1)} />
    </div>
  );
}

function QuoteContent({ placeId, preferHotel, prefill, onRetry }: QuoteScreenProps & { onRetry: () => void }) {
  const state = useQuoteInputs(placeId);
  const loginUrl = `/login?next=${encodeURIComponent(quotePath(placeId, preferHotel, prefill))}`;

  if (state.status !== "ready") {
    return <section className={card}>
      {state.status === "error" ? <Retry message="업체 정보를 불러오지 못했어요." onRetry={onRetry} /> :
        <p role="status">{state.status === "loading" ? "업체 정보를 불러오고 있어요." : "공개 업체를 찾을 수 없어요."}</p>}
    </section>;
  }
  const { place, petList } = state;
  return (
    <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:gap-6">
      <section className={card}>
        {place.imageUrl && <AssetImage src={place.imageUrl} alt={place.name + " 대표 사진"}
          className="mb-5 aspect-[2/1] w-full rounded-2xl object-cover" />}
        <PawIcon className="mb-2 size-5 text-brand" />
        <h2 className="text-xl font-bold md:text-2xl">{place.name}</h2>
        <p className="mt-2 text-sm text-foreground-muted">{place.address}</p>
        {place.description && <p className="mt-3 whitespace-pre-line text-sm leading-6">{place.description}</p>}
      </section>
      <section className={card} aria-label="견적 조건">
        {!place.trialAvailable && (!place.isDemo || place.categories.includes("hospital")) ? <p>이 업체는 견적을 제공하지 않아요.</p> :
          !place.services?.length ? <p>현재 견적을 조회할 수 있는 메뉴나 객실이 없어요.</p> :
          petList.status === "login" ? (
            <><p>내 반려견의 견적을 확인하려면 로그인해 주세요.</p>
              <Link href={loginUrl} className="mt-3 inline-flex font-bold text-brand underline">로그인</Link></>
          ) : petList.status === "ready" ? (
            petList.pets.length > 0 ? <QuoteForm place={place} services={place.services}
              pets={petList.pets} preferHotel={preferHotel} prefill={prefill} /> : (
              <><p>견적을 확인하려면 반려견 프로필을 먼저 등록해 주세요.</p>
                <Link href="/dog-profile" className="mt-3 inline-flex font-bold text-brand underline">반려견 등록</Link></>
            )
          ) : <Retry message="반려견을 불러오지 못했어요." onRetry={onRetry} />}
      </section>
    </div>
  );
}

function Retry({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <><p role="alert">{message}</p>
    <button type="button" onClick={onRetry} className="mt-3 font-bold text-brand underline">다시 시도</button></>;
}
