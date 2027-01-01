"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ProductLoadError } from "@/components/ProductLoadError";
import { getPlaceReviews, publicRow, type ReviewSort } from "../api";
import { useReviews } from "../hooks/useReviews";
import { ReviewList } from "./ReviewList";
import { ReviewRating } from "./ReviewRating";

export function PlaceReviews({ placeId }: { placeId: string }) {
  const [sort, setSort] = useState<ReviewSort>("recent");
  const [page, setPage] = useState(1);
  const section = useRef<HTMLElement>(null);

  // 업체 정보를 받은 뒤에야 후기 영역이 생겨서 첫 화면의 앵커 이동이 누락될 수 있다.
  useEffect(() => {
    if (window.location.hash === "#reviews") {
      section.current?.scrollIntoView({ block: "start" });
    }
  }, [placeId]);

  return <section ref={section} id="reviews" className="min-w-0 scroll-mt-24 rounded-3xl border border-surface-border bg-white p-5 text-brand md:p-7">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">보호자 이용 후기</h2>
      <select className="cursor-pointer text-sm" aria-label="후기 정렬" value={sort}
        onChange={event => { setSort(event.target.value as ReviewSort); setPage(1); }}>
        <option value="recent">최신순</option>
        <option value="high">별점 높은순</option>
        <option value="low">별점 낮은순</option>
      </select>
    </div>
    <PageResults key={placeId + sort + page} placeId={placeId} sort={sort} page={page} move={setPage} />
  </section>;
}

function PageResults({ placeId, sort, page, move }: {
  placeId: string; sort: ReviewSort; page: number; move: (page: number) => void;
}) {
  const load = useCallback((signal: AbortSignal) => getPlaceReviews(placeId, sort, page, signal), [placeId, sort, page]);
  const { result, retry } = useReviews(load);
  if (!result) return <p role="status">후기를 불러오는 중이에요.</p>;
  if ("error" in result) return <ProductLoadError message={result.error} retry={retry} />;
  const { averageRating, ratingDistribution, reviewCount, reviews, pageSize } = result.data;
  const pages = Math.ceil(reviewCount / pageSize);
  return <>
    {averageRating !== null && <ReviewRating score={averageRating.toFixed(1)}
      counts={[5,4,3,2,1].map(n => ratingDistribution[n])} total={reviewCount} />}
    <p role="status" className="border-b border-surface-border pb-3 text-sm font-bold">전체 {reviewCount}건</p>
    <ReviewList rows={reviews.map(publicRow)} />
    {pages > 1 && <nav aria-label="후기 페이지" className="flex items-center justify-center gap-5 text-sm font-bold">
      <button disabled={page === 1} className="p-3 disabled:opacity-40" onClick={() => move(page-1)}>이전</button>
      <span>{page} / {pages}</span>
      <button disabled={page >= pages} className="p-3 disabled:opacity-40" onClick={() => move(page+1)}>다음</button>
    </nav>}
  </>;
}
