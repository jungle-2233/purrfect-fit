"use client";

import { useEffect, useState } from "react";
import { fetchProductReviews, fetchReviewSummary } from "./api";
import type { ProductReviews, ReviewSummary } from "./types";

export type ProductReviewsState = { status: "loading" | "failed" } | ({ status: "ready"; summary: ReviewSummary | null } & ProductReviews);

/** petId가 있으면 그 아이와 가까운 후기부터 받고 요약도 받는다. 요약을 못 받아도 후기 목록은 준다. */
async function read(productId: string, petId: string | null): Promise<ProductReviewsState> {
  const summary = petId ? fetchReviewSummary(productId, petId).catch(() => null) : null;
  const [data, found] = await Promise.all([fetchProductReviews(productId, petId), summary]);
  return { status: "ready", ...data, summary: found };
}

/**
 * 상품의 후기. 로그인하지 않아도 볼 수 있다.
 * petId가 있으면 그 아이와 가까운 후기부터 받고, 비슷한 아이 요약(summary)도 함께 받는다.
 */
export function useProductReviews(productId: string, petId: string | null): ProductReviewsState {
  const [loaded, setLoaded] = useState<{ productId: string; state: ProductReviewsState } | null>(null);

  useEffect(() => {
    let ignore = false;
    read(productId, petId)
      // 아이에 맞춘 목록을 못 받았으면 누구나 볼 수 있는 전체 목록으로 대신한다.
      .catch(() => (petId ? read(productId, null) : Promise.reject()))
      .then(
        (state) => {
          if (!ignore) setLoaded({ productId, state });
        },
        () => {
          // 이미 보여 주던 목록이 있으면 실패로 바꾸지 않고 그대로 둔다.
          if (!ignore) setLoaded((current) => (current?.productId === productId && current.state.status === "ready" ? current : { productId, state: { status: "failed" } }));
        },
      );
    return () => {
      ignore = true;
    };
  }, [productId, petId]);

  // 아이 정보가 늦게 와 다시 읽는 동안에도 먼저 받은 목록을 그대로 보여 줘 깜빡이지 않게 한다.
  return loaded?.productId === productId ? loaded.state : { status: "loading" };
}
