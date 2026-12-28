"use client";

import { useEffect, useState } from "react";
import { fetchProductReviews, fetchReviewSummary } from "../api";
import type { ProductReviews, ReviewSummary } from "../types";

type State = { status: "loading" | "failed" } | ({ status: "ready"; summary: ReviewSummary | null } & ProductReviews);

/**
 * 상품의 후기. 로그인하지 않아도 볼 수 있다.
 * petId가 있으면 그 아이와 가까운 후기부터 받고, 비슷한 아이 요약(summary)도 함께 받는다.
 */
export function useProductReviews(productId: string, petId: string | null): State {
  const key = `${productId}:${petId}`;
  const [loaded, setLoaded] = useState<{ key: string; state: State } | null>(null);

  useEffect(() => {
    let ignore = false;
    // 요약을 못 받아도 후기 목록은 보여 준다.
    const summary = petId ? fetchReviewSummary(productId, petId).catch(() => null) : null;
    Promise.all([fetchProductReviews(productId, petId), summary])
      .then(([data, summary]): State => ({ status: "ready", ...data, summary }))
      .catch((): State => ({ status: "failed" }))
      .then((state) => {
        if (!ignore) setLoaded({ key, state });
      });
    return () => {
      ignore = true;
    };
  }, [key, productId, petId]);

  return loaded?.key === key ? loaded.state : { status: "loading" };
}
