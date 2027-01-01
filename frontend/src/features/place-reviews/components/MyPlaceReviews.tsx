"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useState } from "react";
import { ProductLoadError } from "@/components/ProductLoadError";
import { useMockSession } from "@/entities/session/useMockSession";
import { getMyReviews, ownRow, type Filter, type OwnReview } from "../api";
import { useReviews, useReviewSubmit } from "../hooks/useReviews";
import { ReviewForm } from "./ReviewForm";
import { ReviewList } from "./ReviewList";

const action = "block rounded-2xl border border-surface-border p-3 text-center text-sm font-bold hover:bg-surface";
const filters = { all: "전체", grooming: "미용", hotel: "호텔" } as const;

export function MyPlaceReviews({ reservationId }: { reservationId?: string }) {
  const { session, restoring } = useMockSession();
  const pathname = usePathname();
  const [filter, setFilter] = useState<Filter>("all");
  if (restoring) return <p role="status">계정을 확인하고 있어요.</p>;
  if (!session) return <Link className={action} href={"/login?next=" + encodeURIComponent(pathname)}>로그인하고 내 후기 보기</Link>;
  return <section className="min-w-0 rounded-2xl border border-surface-border bg-white p-5 text-brand">
    {reservationId ? <h2 className="mb-4 text-lg font-bold">이용 후기</h2> :
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {(Object.keys(filters) as Filter[]).map(key =>
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
              className="rounded-full border border-surface-border px-4 py-2 text-sm font-bold aria-pressed:bg-brand aria-pressed:text-white">
              {filters[key]}
            </button>)}
        </div>
        <Link className="text-sm font-bold underline" href="/my-page/reservations">예약 내역에서 후기 작성하기</Link>
      </div>}
    <MyResults key={session.userId + filter + reservationId} filter={filter} reservationId={reservationId} />
  </section>;
}

function MyResults({ filter, reservationId }: { filter: Filter; reservationId?: string }) {
  const load = useCallback((signal: AbortSignal) => getMyReviews(filter, signal), [filter]);
  const { result, retry } = useReviews(load);
  if (!result) return <p role="status">후기를 불러오는 중이에요.</p>;
  if ("error" in result) return <ProductLoadError message={result.error} retry={retry} />;
  const { reviews, reviewCount } = result.data;
  if (reservationId) return <VisitReview reservationId={reservationId}
    existing={reviews.find(review => review.reservationId === reservationId)} />;
  return <>
    <h2 className="border-b border-surface-border pb-3 font-bold">작성한 후기 {reviewCount}건</h2>
    <ReviewList personal rows={reviews.map(ownRow)} />
  </>;
}

function VisitReview({ reservationId, existing }: { reservationId: string; existing?: OwnReview }) {
  const { saved, save, saving, message } = useReviewSubmit(reservationId);
  const review = existing ?? saved;
  if (review) return <>
    <h3 role="status" className="font-bold">{message || "내가 쓴 후기"}</h3>
    <ReviewList rows={[ownRow(review)]} />
    <div className="grid gap-2 sm:grid-cols-2">
      <Link className={action} href={ownRow(review).href}>업체 후기 보기</Link>
      <Link className={action} href="/my-page/place-reviews">내 업체 후기 모아보기</Link>
    </div>
  </>;
  return <>
    <p className="mb-4 text-sm text-foreground-muted">후기는 익명으로 공개돼요. 본문에 이름이나 연락처를 적지 마세요.</p>
    {message && <p role="alert" className="mb-3 text-danger">{message}</p>}
    <ReviewForm hint="시설이나 서비스 등 이용 경험을 들려주세요." save={save} saving={saving} />
  </>;
}
