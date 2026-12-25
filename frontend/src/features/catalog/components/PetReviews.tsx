"use client";

import { useState } from "react";
import { useMemberDog } from "../hooks/useMemberDog";
import { exampleReviews } from "../exampleReviews";
import { withParticle } from "../particle";
import { resultLabels, similarReviews } from "../petFit";
import type { Product } from "../types";

const RESULTS = ["good", "ok", "bad"] as const;
const resultStyle = { good: "bg-safe-soft text-safe", ok: "bg-surface-muted text-foreground-muted", bad: "bg-warn-soft text-warn" };

function Stars({ rating }: { rating: number }) {
  const filled = Math.round(rating);
  return <span role="img" aria-label={`5점 중 ${rating}점`} className="tracking-tight text-amber-600">{"★".repeat(filled)}{"☆".repeat(5 - filled)}</span>;
}

export function PetReviews({ item }: { item: Product }) {
  const { profile } = useMemberDog();
  const [showAll, setShowAll] = useState(false);
  const dog = profile.status === "ready" ? profile.dog : null;
  const all = exampleReviews(item.productId);
  const similar = similarReviews(all, dog?.weightKg ?? null);
  const onlySimilar = similar.length > 0 && !showAll;
  const shown = onlySimilar ? similar : all;
  const labels = resultLabels(item);
  const average = Number((all.reduce((sum, review) => sum + review.rating, 0) / all.length).toFixed(1));
  const goodCount = shown.filter((review) => review.result === "good").length;
  const chip = "rounded-full border border-surface-border px-4 py-2 aria-pressed:border-safe aria-pressed:bg-safe aria-pressed:text-white";

  return (
    <section id="reviews" className="scroll-mt-32 border-t border-surface-border py-8">
      <h2 className="text-xl font-bold">
        구매 후기 <span className="text-safe">{all.length}</span>
        <span className="ml-2 rounded-full bg-safe-soft px-3 py-1 text-xs text-safe">예시 후기</span>
      </h2>
      <div className="my-5 grid items-center gap-6 rounded-xl bg-[#f5f8f5] p-6 md:grid-cols-[160px_1fr]">
        <div>
          <strong className="text-3xl font-black">{average.toFixed(1)}</strong>
          <p><Stars rating={average} /></p>
          <p className="text-xs text-foreground-muted">전체 후기 {all.length}개 평균</p>
        </div>
        <div className="text-sm">
          <b className="text-safe">
            {onlySimilar && dog ? `${withParticle(dog.name, "과", "와")} 비슷한 ` : "후기를 쓴 "}
            {shown.length}마리 중 {goodCount}마리 {labels.good}
          </b>
          <dl className="mt-2 space-y-1.5">
            {RESULTS.map((result) => {
              const count = shown.filter((review) => review.result === result).length;
              return (
                <div key={result} className="flex items-center gap-3">
                  <dt className="w-14 shrink-0 font-bold">{labels[result]}</dt>
                  <dd className="flex flex-1 items-center gap-3">
                    <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-[#e3e8e4]">
                      <span className={`block h-full rounded-full ${result === "good" ? "bg-safe" : "bg-[#a9bfb2]"}`} style={{ width: `${(count / shown.length) * 100}%` }} />
                    </span>
                    {count}마리
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      </div>
      {dog && similar.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm font-bold">
          <button type="button" aria-pressed={onlySimilar} onClick={() => setShowAll(false)} className={chip}>
            {withParticle(dog.name, "과", "와")} 비슷한 아이 ({similar.length})
          </button>
          <button type="button" aria-pressed={!onlySimilar} onClick={() => setShowAll(true)} className={chip}>전체 ({all.length})</button>
        </div>
      )}
      {dog && similar.length === 0 && (
        <p className="mb-4 text-sm text-foreground-muted">
          {dog.weightKg === null ? "프로필에 몸무게를 넣으면 비슷한 아이의 후기를 먼저 보여 드려요." : `${withParticle(dog.name, "과", "와")} 몸무게가 비슷한 아이의 후기가 아직 없어 전체 후기를 보여 드려요.`}
        </p>
      )}
      <ul className="space-y-3">
        {shown.map((review) => (
          <li key={review.text} className="rounded-xl border border-surface-border p-4 text-sm">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span><Stars rating={review.rating} /> {review.rating.toFixed(1)}</span>
              <b>{review.breed} · {review.weightKg.toFixed(1)}kg · {review.ageYears}살 · {review.option} 구매</b>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${resultStyle[review.result]}`}>{labels[review.result]}</span>
              <time dateTime={review.date} className="ml-auto text-xs text-foreground-muted">{review.date.replaceAll("-", ".")}</time>
            </div>
            <p className="mt-2">{review.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
