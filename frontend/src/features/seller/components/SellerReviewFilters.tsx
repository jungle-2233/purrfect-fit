"use client";

import { Card } from "@/components/Card";
import type { ReviewFilters, ReviewReplyStatusFilter } from "../hooks/useSellerReviews";

const REPLY_STATUS_FILTERS: Array<{ value: ReviewReplyStatusFilter; label: string }> = [
  { value: "all", label: "전체" },
  { value: "unanswered", label: "미답변" },
  { value: "answered", label: "답변 완료" },
];

const FIT_TAG_OPTIONS = [
  { value: "all", label: "전체 핏 태그" },
  { value: "fit_issue", label: "치수·적합성 이슈만" },
  { value: "작아요", label: "작아요" },
  { value: "타이트함", label: "타이트함" },
  { value: "딱 맞아요", label: "딱 맞아요" },
  { value: "넉넉함", label: "넉넉함" },
  { value: "커요", label: "커요" },
];

export function SellerReviewFilters({
  filters,
  productOptions,
  onChange,
  onReset,
}: {
  filters: ReviewFilters;
  productOptions: Array<{ productId: string; productName: string }>;
  onChange: (patch: Partial<ReviewFilters>) => void;
  onReset: () => void;
}) {
  return (
    <Card title="리뷰 필터">
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="답변 상태 필터">
            {REPLY_STATUS_FILTERS.map((item) => {
              const active = filters.replyStatus === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ replyStatus: item.value })}
                  className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? "bg-(--brand) text-white"
                      : "bg-(--field) text-(--sub) hover:bg-(--chip) hover:text-(--brand)"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-(--brand)">
            <input
              type="checkbox"
              checked={filters.photoOnly}
              onChange={(event) => onChange({ photoOnly: event.target.checked })}
              className="size-4 accent-(--brand)"
            />
            포토 리뷰만 보기
          </label>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <select
            aria-label="상품 필터"
            value={filters.productId}
            onChange={(event) => onChange({ productId: event.target.value })}
            className="h-9 rounded-[10px] border border-(--line) bg-(--field) px-3 text-xs font-bold outline-none focus:border-(--brand)"
          >
            <option value="all">전체 상품</option>
            {productOptions.map((product) => (
              <option key={product.productId} value={product.productId}>
                {product.productName}
              </option>
            ))}
          </select>

          <select
            aria-label="평점 필터"
            value={filters.rating}
            onChange={(event) => onChange({ rating: event.target.value })}
            className="h-9 rounded-[10px] border border-(--line) bg-(--field) px-3 text-xs font-bold outline-none focus:border-(--brand)"
          >
            <option value="all">전체 평점</option>
            {[5, 4, 3, 2, 1].map((score) => (
              <option key={score} value={String(score)}>
                {score}점
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <select
              aria-label="핏 태그 필터"
              value={filters.fitTag}
              onChange={(event) => onChange({ fitTag: event.target.value })}
              className="h-9 min-w-0 flex-1 rounded-[10px] border border-(--line) bg-(--field) px-3 text-xs font-bold outline-none focus:border-(--brand)"
            >
              {FIT_TAG_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onReset}
              className="shrink-0 cursor-pointer rounded-[10px] border border-(--line) bg-white px-3 text-xs font-bold text-(--sub) hover:border-(--brand) hover:text-(--brand)"
            >
              초기화
            </button>
          </div>
        </div>
      </div>
    </Card>
  );
}
