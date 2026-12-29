"use client";

import { useState } from "react";
import { ReviewPhotos } from "@/components/ReviewPhotos";
import { breedName } from "@/entities/pet/breeds";
import { answerLabels } from "@/entities/review/answers";
import { useMemberDog } from "../hooks/useMemberDog";
import { useProductReviews } from "@/entities/review/useProductReviews";
import { withParticle } from "@/lib/particle";
import { afterEatingCounts, answerCounts, closeFitText, countDogs, countRows, stageText } from "@/entities/review/reviewSummary";
import type { ProductReview } from "@/entities/review/types";
import { ReviewSummaryText } from "./ReviewSummaryText";

function Stars({ rating }: { rating: number }) {
  const filled = Math.round(rating);
  return <span role="img" aria-label={`5점 중 ${rating}점`} className="tracking-tight text-amber-600">{"★".repeat(filled)}{"☆".repeat(5 - filled)}</span>;
}

function ReviewItem({ review }: { review: ProductReview }) {
  const dog = [breedName(review.breed), review.weightKg !== null && `${review.weightKg.toFixed(1)}kg`, review.sizeLabel && `${review.sizeLabel} 구매`].filter(Boolean);
  const date = review.createdAt.slice(0, 10);
  return (
    <li className="rounded-xl border border-surface-border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {review.rating !== null && <span><Stars rating={review.rating} /> {review.rating.toFixed(1)}</span>}
        {dog.length > 0 && <b>{dog.join(" · ")}</b>}
        {answerLabels(review.answers ?? {}).map((label) => (
          <span key={label} className="rounded-full bg-safe-soft px-3 py-1 text-xs font-bold text-safe">{label}</span>
        ))}
        {review.source === "example" && <span className="rounded-full bg-surface-muted px-3 py-1 text-xs text-foreground-muted">예시 데이터</span>}
        <time dateTime={date} className="ml-auto text-xs text-foreground-muted">{date.replaceAll("-", ".")}</time>
      </div>
      {review.content && <p className="mt-2 break-words whitespace-pre-line">{review.content}</p>}
      {review.imageUrls.length > 0 && <div className="mt-3"><ReviewPhotos urls={review.imageUrls} /></div>}
    </li>
  );
}

export function PetReviews({ item }: { item: { productId: string } }) {
  const { profile } = useMemberDog();
  const dog = profile.status === "ready" ? profile.dog : null;
  const state = useProductReviews(item.productId, dog?.petId ?? null, true);
  const [showAll, setShowAll] = useState(false);
  const heading = "text-xl font-bold";
  const section = "scroll-mt-32 border-t border-surface-border py-8";

  if (state.status !== "ready" || state.reviews.length === 0) {
    return (
      <section id="reviews" className={section}>
        <h2 className={`mb-4 ${heading}`}>구매 후기</h2>
        {state.status === "loading" && <p role="status">후기를 불러오는 중이에요.</p>}
        {state.status === "failed" && <p role="alert">후기를 불러오지 못했어요. 새로고침해 주세요.</p>}
        {state.status === "ready" && <p>아직 등록된 후기가 없어요.</p>}
      </section>
    );
  }

  const all = state.reviews;
  // 비슷한 아이는 서버가 고른다. 3마리가 안 모였으면 stage가 null이고 전체 후기를 보여 준다.
  const { summary } = state;
  const stage = summary?.stage ?? null;
  const similar = stage ? all.filter(({ reviewId }) => summary?.sourceReviewIds.includes(reviewId)) : [];
  const onlySimilar = similar.length > 0 && !showAll;
  const shown = onlySimilar ? similar : all;
  const counts = onlySimilar && summary ? countRows(summary.counts) : answerCounts(shown);
  const dogs = onlySimilar && summary ? summary.sampleCount : countDogs(shown);
  const afterEating = afterEatingCounts(all);
  const chip = "rounded-full border border-surface-border px-4 py-2 aria-pressed:border-safe aria-pressed:bg-safe aria-pressed:text-white";

  return (
    <section id="reviews" className={section}>
      <h2 className={heading}>
        구매 후기 <span className="text-safe">{state.totalCount}</span>
        {/* 예시 후기로 센 숫자를 실제 후기의 숫자로 읽지 않게 알린다. */}
        {all.some(({ source }) => source === "example") && <span className="ml-2 rounded-full bg-surface-muted px-3 py-1 text-xs font-normal text-foreground-muted">예시 데이터 포함</span>}
      </h2>
      <div className="my-5 grid items-center gap-6 rounded-xl bg-[var(--review-panel,#f5f8f5)] p-6 md:grid-cols-[160px_1fr]">
        <div>
          <strong className="text-3xl font-black">{state.ratingAverage === null ? "—" : state.ratingAverage.toFixed(1)}</strong>
          {state.ratingAverage !== null && <p><Stars rating={state.ratingAverage} /></p>}
          {/* 평균은 별점이 있는 후기만으로 낸다. 모아 온 후기처럼 별점이 없는 후기는 빠진다. */}
          <p className="text-xs text-foreground-muted">
            {state.ratingAverage === null ? "아직 별점을 남긴 후기가 없어요" : `전체 후기 ${state.totalCount}개 중 별점을 남긴 후기의 평균`}
          </p>
        </div>
        <div className="text-sm">
          <b className="text-safe">
            {onlySimilar && dog && stage ? `${withParticle(dog.name, "과", "와")} ${stageText(stage)} ` : "후기를 쓴 "}
            {dogs}마리의 답
          </b>
          {counts ? (
            <dl className="mt-2 space-y-1.5">
              {counts.map(({ label, count }) => (
                <div key={label} className="flex items-center gap-3">
                  <dt className="w-24 shrink-0 font-bold">{label}</dt>
                  <dd className="flex flex-1 items-center gap-3">
                    <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--review-track,#e3e8e4)]">
                      <span className="block h-full rounded-full bg-safe" style={{ width: `${(count / dogs) * 100}%` }} />
                    </span>
                    {count}마리
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-2 text-foreground-muted">고른 답이 있는 후기가 아직 없어요.</p>
          )}
        </div>
      </div>
      {onlySimilar && summary && <ReviewSummaryText summary={summary} isWriting={state.isWriting} />}
      {dog && summary?.closeFit && <p className="mb-4 rounded-xl border border-surface-border p-4 text-sm font-bold">{closeFitText(dog.name, summary.closeFit)}</p>}
      {afterEating && (
        <p className="mb-4 text-sm">
          <b>먹은 뒤</b> {afterEating.map(({ label, count }) => `${label} ${count}마리`).join(" · ")}
          {/* 원인은 알 수 없어 숫자만 말한다. */}
          <span className="text-foreground-muted"> (후기 전체 기준)</span>
        </p>
      )}
      {dog && similar.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm font-bold">
          <button type="button" aria-pressed={onlySimilar} onClick={() => setShowAll(false)} className={chip}>
            {withParticle(dog.name, "과", "와")} 비슷한 아이 ({similar.length})
          </button>
          <button type="button" aria-pressed={!onlySimilar} onClick={() => setShowAll(true)} className={chip}>전체 ({all.length})</button>
        </div>
      )}
      {/* 요약을 못 받았을 때는 3마리가 안 된다고 말하지 않는다. 몇 마리인지 모르기 때문이다. */}
      {dog && similar.length === 0 && (dog.weightKg === null || summary) && (
        <p className="mb-4 text-sm text-foreground-muted">
          {dog.weightKg === null ? "프로필에 몸무게를 넣으면 비슷한 아이의 후기를 먼저 보여 드려요." : `${withParticle(dog.name, "과", "와")} 비슷한 아이의 후기가 아직 3마리가 안 돼 전체 후기를 보여 드려요.`}
        </p>
      )}
      <ul className="space-y-3">
        {shown.map((review) => <ReviewItem key={review.reviewId} review={review} />)}
      </ul>
      {state.totalCount > all.length && <p className="mt-4 text-sm text-foreground-muted">최근 후기 {all.length}개만 보여 드려요.</p>}
    </section>
  );
}
