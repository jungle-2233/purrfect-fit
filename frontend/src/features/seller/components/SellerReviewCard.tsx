"use client";

import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { ErrorText } from "@/components/Card";
import { breedName } from "@/entities/pet/breeds";
import {
  deriveReviewTags,
  formatPetProfile,
  formatReviewDateTime,
  formatReviewSource,
  hasReviewFitIssue,
} from "../reviewHelpers";
import type { SellerReviewItem } from "../reviewsTypes";
import { SellerStatusBadge, type SellerBadgeTone } from "./SellerStatusBadge";

interface SellerReviewCardProps {
  review: SellerReviewItem;
  draft: string;
  isSubmitting: boolean;
  error?: string;
  onChangeDraft: (text: string) => void;
  onSubmitReply: (overrideText?: string) => Promise<boolean>;
}

function getTagTone(tag: string, hasFitIssue: boolean): SellerBadgeTone {
  if (tag === "작았어요" || tag === "컸어요") return "warn";
  if (tag === "딱 맞았어요") return "safe";
  return hasFitIssue ? "warn" : "neutral";
}

export function SellerReviewCard({
  review,
  draft,
  isSubmitting,
  error,
  onChangeDraft,
  onSubmitReply,
}: SellerReviewCardProps) {
  const [editingReply, setEditingReply] = useState(false);
  const petParts = formatPetProfile(review, breedName(review.breed));
  const tags = deriveReviewTags(review.answers);
  const fitIssue = hasReviewFitIssue(review.answers);
  const imageUrls = review.imageUrls ?? [];
  const ratingLabel = review.rating !== null ? `★ ${review.rating.toFixed(1)}` : "별점 없음";
  const contentText = review.content ?? "";

  const replyInputId = `review-reply-${review.reviewId}`;
  const errorId = `review-reply-err-${review.reviewId}`;
  const showForm = !review.sellerReply || editingReply;

  async function handleSubmit() {
    const ok = await onSubmitReply(draft);
    if (ok) {
      setEditingReply(false);
    }
  }

  return (
    <article className="grid gap-3.5 rounded-2xl border border-(--line) bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${review.rating !== null ? "bg-(--chip) text-(--brand)" : "bg-(--field) text-(--sub)"}`}>
              {ratingLabel}
            </span>
            <h3 className="text-sm font-bold text-foreground">{review.productName}</h3>
            {fitIssue && <SellerStatusBadge tone="warn" label="치수·적합성 이슈" />}
            {review.source === "example" && <SellerStatusBadge tone="neutral" label="예시 데이터" />}
          </div>
          <p className="text-xs text-(--sub)">
            {formatReviewSource(review.source)} · {formatReviewDateTime(review.createdAt)}
          </p>
        </div>
        <SellerStatusBadge
          tone={review.sellerReply ? "safe" : "danger"}
          label={review.sellerReply ? "답변 완료" : "미답변"}
        />
      </div>

      {(petParts.length > 0 || tags.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
          {petParts.length > 0 && (
            <span className="text-(--sub)" aria-label="반려동물 실착 정보">
              {petParts.join(" · ")}
            </span>
          )}
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tags.map((tag) => (
                <SellerStatusBadge key={tag} tone={getTagTone(tag, fitIssue)} label={tag} />
              ))}
            </div>
          )}
        </div>
      )}

      {contentText && (
        <p className="text-sm leading-6 whitespace-pre-line text-foreground">{contentText}</p>
      )}

      {imageUrls.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {imageUrls.map((url, index) => (
            <div
              key={`${review.reviewId}-photo-${index}`}
              className="size-20 overflow-hidden rounded-xl border border-(--line) bg-(--field)"
            >
              <AssetImage
                src={url}
                alt={`${review.productName} 후기 사진 ${index + 1}`}
                width={80}
                height={80}
                className="size-full object-cover"
              />
            </div>
          ))}
        </div>
      )}

      {review.sellerReply && !editingReply && (
        <div className="grid gap-2 rounded-xl border border-(--line) bg-(--notice) p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-(--brand)">
              판매자 답글{" "}
              {review.sellerRepliedAt ? `· ${formatReviewDateTime(review.sellerRepliedAt)}` : ""}
              {review.sellerReplyUpdatedAt ? " (수정됨)" : ""}
            </span>
            <button
              type="button"
              onClick={() => {
                onChangeDraft(review.sellerReply ?? "");
                setEditingReply(true);
              }}
              className="cursor-pointer rounded-lg border border-(--line) bg-white px-2.5 py-1 text-xs font-bold text-(--brand) hover:border-(--brand)"
            >
              답글 수정
            </button>
          </div>
          <p className="text-sm leading-6 whitespace-pre-line text-foreground">
            {review.sellerReply}
          </p>
        </div>
      )}

      {showForm && (
        <div className="grid gap-2 rounded-xl border border-(--line) bg-(--field) p-3.5">
          <label htmlFor={replyInputId} className="text-xs font-bold text-(--brand)">
            {review.sellerReply ? "판매자 답글 수정" : "판매자 답글 작성"}
          </label>
          <textarea
            id={replyInputId}
            rows={2}
            maxLength={2000}
            disabled={isSubmitting}
            value={draft}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => onChangeDraft(event.target.value)}
            placeholder="고객 피드백에 대한 감사 인사와 안내 사항을 입력해 주세요."
            className="w-full rounded-[10px] border border-(--line) bg-white px-3 py-2 text-sm outline-none focus:border-(--brand) disabled:opacity-60"
          />
          <ErrorText id={errorId}>{error}</ErrorText>
          <div className="flex justify-end gap-2">
            {editingReply && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setEditingReply(false)}
                className="cursor-pointer rounded-[10px] border border-(--line) bg-white px-3 py-1.5 text-xs font-bold text-(--sub) hover:border-(--brand) disabled:cursor-not-allowed disabled:opacity-60"
              >
                취소
              </button>
            )}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleSubmit}
              className="cursor-pointer rounded-[10px] bg-(--brand) px-4 py-1.5 text-xs font-bold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? "저장 중..." : review.sellerReply ? "답글 수정 저장" : "답글 등록"}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
