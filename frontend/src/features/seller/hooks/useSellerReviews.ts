"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchSellerDashboard } from "../api";
import { fetchSellerReviews, replySellerReview } from "../reviewsApi";
import { deriveReviewTags, hasReviewFitIssue } from "../reviewHelpers";
import type { SellerReviewItem, SellerReviewsResponse } from "../reviewsTypes";
import type { SellerDashboardBadges } from "../types";

export type ReviewReplyStatusFilter = "all" | "unanswered" | "answered";

export interface ReviewFilters {
  productId: string;
  rating: string;
  photoOnly: boolean;
  fitTag: string;
  replyStatus: ReviewReplyStatusFilter;
}

const DEFAULT_FILTERS: ReviewFilters = {
  productId: "all",
  rating: "all",
  photoOnly: false,
  fitTag: "all",
  replyStatus: "all",
};

function matchesReviewFilters(review: SellerReviewItem, filters: ReviewFilters): boolean {
  if (filters.productId !== "all" && review.productId !== filters.productId) return false;
  if (filters.rating !== "all" && (review.rating ?? 0) !== Number(filters.rating)) return false;
  if (filters.photoOnly && (review.imageUrls ?? []).length === 0) return false;

  const fitIssue = hasReviewFitIssue(review.answers);
  if (filters.fitTag === "fit_issue" && !fitIssue) return false;
  if (
    filters.fitTag !== "all" &&
    filters.fitTag !== "fit_issue" &&
    !deriveReviewTags(review.answers).includes(filters.fitTag)
  ) {
    return false;
  }

  if (filters.replyStatus === "unanswered" && Boolean(review.sellerReply)) return false;
  if (filters.replyStatus === "answered" && !review.sellerReply) return false;
  return true;
}

function collectProductOptions(reviews: SellerReviewItem[]) {
  const seen = new Map<string, string>();
  for (const review of reviews) {
    if (!seen.has(review.productId)) seen.set(review.productId, review.productName);
  }
  return Array.from(seen.entries()).map(([productId, productName]) => ({ productId, productName }));
}

function useReviewsLoader(reloadKey: number) {
  const [data, setData] = useState<SellerReviewsResponse | null>(null);
  const [storeName, setStoreName] = useState("");
  const [badges, setBadges] = useState<Partial<SellerDashboardBadges>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    Promise.all([fetchSellerReviews(), fetchSellerDashboard().catch(() => null)])
      .then(([reviewsData, dashboard]) => {
        if (!active) return;
        setData(reviewsData);
        if (dashboard) {
          setStoreName(dashboard.store.storeName);
          setBadges(dashboard.badges);
        }
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "리뷰 목록을 불러오지 못했어요.");
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  return { data, setData, storeName, badges, loading, setLoading, error, setError };
}

export function useSellerReviews() {
  const [reloadKey, setReloadKey] = useState(0);
  const { data, setData, storeName, badges, loading, setLoading, error, setError } =
    useReviewsLoader(reloadKey);
  const [filters, setFilters] = useState<ReviewFilters>(DEFAULT_FILTERS);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [replyErrors, setReplyErrors] = useState<Record<string, string>>({});
  const [submittingReviewId, setSubmittingReviewId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadKey((prev) => prev + 1);
  }, [setError, setLoading]);

  const updateFilters = useCallback((patch: Partial<ReviewFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetFilters = useCallback(() => setFilters(DEFAULT_FILTERS), []);

  const setDraft = useCallback((reviewId: string, text: string) => {
    setDrafts((prev) => ({ ...prev, [reviewId]: text }));
    setReplyErrors((prev) => {
      if (!prev[reviewId]) return prev;
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });
  }, []);

  const submitReply = useCallback(
    async (reviewId: string, overrideText?: string): Promise<boolean> => {
      const text = (overrideText ?? drafts[reviewId] ?? "").trim();
      if (!text) {
        setReplyErrors((prev) => ({
          ...prev,
          [reviewId]: "고객에게 전달할 답글 내용을 입력해 주세요.",
        }));
        return false;
      }

      setSubmittingReviewId(reviewId);
      setReplyErrors((prev) => {
        const next = { ...prev };
        delete next[reviewId];
        return next;
      });

      try {
        const updated = await replySellerReview(reviewId, { sellerReply: text });
        setData((prev) => {
          if (!prev) return prev;
          const nextReviews = prev.reviews.map((item) =>
            item.reviewId === reviewId ? updated : item,
          );
          return {
            ...prev,
            summary: {
              ...prev.summary,
              unansweredCount: nextReviews.filter((item) => !item.sellerReply).length,
            },
            reviews: nextReviews,
          };
        });
        setDrafts((prev) => {
          const next = { ...prev };
          delete next[reviewId];
          return next;
        });
        setStatusMessage(`${updated.productName} 리뷰에 판매자 답글을 등록했어요.`);
        return true;
      } catch (err: unknown) {
        setReplyErrors((prev) => ({
          ...prev,
          [reviewId]: err instanceof Error ? err.message : "답글을 저장하지 못했어요.",
        }));
        return false;
      } finally {
        setSubmittingReviewId(null);
      }
    },
    [drafts, setData],
  );

  const productOptions = useMemo(() => (data ? collectProductOptions(data.reviews) : []), [data]);
  const filteredReviews = useMemo(
    () => (data ? data.reviews.filter((review) => matchesReviewFilters(review, filters)) : []),
    [data, filters],
  );
  // 답글 등록·수정 직후에도 좌측 메뉴 배지가 상단 미답변 수와 즉시 일치하도록 단일 원천에서 계산한다.
  const syncedBadges = useMemo(
    () => (data ? { ...badges, unansweredReviews: data.summary.unansweredCount } : badges),
    [badges, data],
  );

  return {
    data,
    storeName,
    badges: syncedBadges,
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
  };
}
