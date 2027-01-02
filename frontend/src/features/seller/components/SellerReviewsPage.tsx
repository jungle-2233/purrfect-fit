"use client";

import Link from "next/link";
import { Card } from "@/components/Card";
import { useSellerReviews } from "../hooks/useSellerReviews";
import type { SellerReviewsResponse } from "../reviewsTypes";
import { SellerFrame } from "./SellerFrame";
import { SellerReviewCard } from "./SellerReviewCard";
import { SellerReviewFilters } from "./SellerReviewFilters";
import { REVIEWS_PAGE_META, ReviewsSkeletonBody } from "./SellerReviewsSkeleton";

function ReviewsError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <SellerFrame {...REVIEWS_PAGE_META} activeHref="/seller/reviews">
      <section
        role="alert"
        className="flex flex-col items-start gap-3 rounded-2xl border border-(--line) bg-white p-6"
      >
        <h2 className="text-lg font-bold text-(--danger)">리뷰를 불러오지 못했어요</h2>
        <p className="text-sm text-(--sub)">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="cursor-pointer rounded-[12px] bg-(--brand) px-4 py-2.5 text-sm font-bold text-white transition hover:bg-brand-hover"
        >
          다시 시도
        </button>
      </section>
    </SellerFrame>
  );
}

function ReviewSummaryKpis({ summary }: { summary: SellerReviewsResponse["summary"] }) {
  const items = [
    { label: "전체 리뷰 수", value: `${summary.totalCount}건`, accent: false },
    {
      label: "평균 평점",
      value: summary.averageRating === null ? "-" : `${summary.averageRating.toFixed(1)}점`,
      accent: summary.averageRating !== null,
    },
    {
      label: "미답변 리뷰",
      value: `${summary.unansweredCount}건`,
      accent: summary.unansweredCount > 0,
    },
    {
      label: "치수·적합성 이슈",
      value: `${summary.fitIssueCount}건`,
      accent: summary.fitIssueCount > 0,
    },
  ];

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="rounded-2xl border border-(--line) bg-white p-4">
          <span className="text-xs font-bold text-(--sub)">{item.label}</span>
          <p
            className={`mt-2 text-2xl font-bold ${item.accent ? "text-(--brand)" : "text-foreground"}`}
          >
            {item.value}
          </p>
        </div>
      ))}
    </div>
  );
}

function RepeatFitIssueBanner({
  products,
}: {
  products: SellerReviewsResponse["repeatFitIssueProducts"];
}) {
  if (products.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="반복 치수 이슈 알림"
      className="grid gap-3 rounded-2xl border border-(--line) bg-warn-soft px-5 py-4 text-warn"
    >
      <p className="text-sm font-bold">실착 치수·적합성 이슈가 반복된 상품이 있어요</p>
      <ul className="flex flex-wrap gap-2">
        {products.map((p) => (
          <li key={p.productId}>
            <Link
              href={`/seller/corrections?product=${p.productId}`}
              className="inline-block rounded-[12px] bg-(--brand) px-4 py-2 text-xs font-bold text-white transition hover:bg-brand-hover"
            >
              {p.productName} ({p.issueCount}건) ›
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SellerReviewsPage() {
  const {
    data,
    storeName,
    badges,
    loading,
    error,
    filters,
    productOptions,
    filteredReviews,
    drafts,
    replyErrors,
    submittingReviewId,
    statusMessage,
    updateFilters,
    resetFilters,
    setDraft,
    submitReply,
    retry,
  } = useSellerReviews();

  if (loading && !data) {
    return (
      <SellerFrame {...REVIEWS_PAGE_META} activeHref="/seller/reviews">
        <ReviewsSkeletonBody />
      </SellerFrame>
    );
  }
  if (error && !data) return <ReviewsError message={error} onRetry={retry} />;
  if (!data) return null;

  return (
    <SellerFrame
      {...REVIEWS_PAGE_META}
      storeName={storeName}
      badges={badges}
      activeHref="/seller/reviews"
    >
      <ReviewSummaryKpis summary={data.summary} />
      <RepeatFitIssueBanner products={data.repeatFitIssueProducts} />
      <SellerReviewFilters
        filters={filters}
        productOptions={productOptions}
        onChange={updateFilters}
        onReset={resetFilters}
      />

      {statusMessage && (
        <p
          role="status"
          className="rounded-2xl border border-(--line) bg-safe-soft px-4 py-3 text-sm font-bold text-safe"
        >
          {statusMessage}
        </p>
      )}

      <Card title={`고객 리뷰 (${filteredReviews.length})`}>
        {filteredReviews.length === 0 ? (
          <p className="rounded-xl bg-(--field) px-4 py-10 text-center text-sm text-(--sub)">
            선택한 조건에 맞는 리뷰가 없어요.
          </p>
        ) : (
          <div className="grid gap-3">
            {filteredReviews.map((review) => (
              <SellerReviewCard
                key={review.reviewId}
                review={review}
                draft={drafts[review.reviewId] ?? ""}
                isSubmitting={submittingReviewId === review.reviewId}
                error={replyErrors[review.reviewId]}
                onChangeDraft={(text) => setDraft(review.reviewId, text)}
                onSubmitReply={(overrideText) => submitReply(review.reviewId, overrideText)}
              />
            ))}
          </div>
        )}
      </Card>
    </SellerFrame>
  );
}
