"use client";

import { useEffect, useState } from "react";
import { createReviewSummary, fetchProductReviews, fetchReviewSummary } from "./api";
import type { ProductReviews, ReviewSummary } from "./types";

export type ProductReviewsState = { status: "loading" | "failed" } | ({ status: "ready"; summary: ReviewSummary | null; isWriting: boolean } & ProductReviews);

/** petId가 있으면 그 아이와 가까운 후기부터 받고 요약도 받는다. 요약을 못 받아도 후기 목록은 준다. */
async function read(productId: string, petId: string | null, writesSummary: boolean): Promise<ProductReviewsState> {
  const summary = petId ? fetchReviewSummary(productId, petId).catch(() => null) : null;
  const [data, found] = await Promise.all([fetchProductReviews(productId, petId), summary]);
  // 요약 글을 보여 주는 화면이면, 비슷한 아이가 모였는데 글이 없을 때 이어서 만든다. 목록과 숫자는 기다리지 않고 먼저 보여 준다.
  return { status: "ready", ...data, summary: found, isWriting: writesSummary && found !== null && found.stage !== null && found.pros === null };
}

/**
 * 상품의 후기. 로그인하지 않아도 볼 수 있다.
 * petId가 있으면 그 아이와 가까운 후기부터 받고, 비슷한 아이 요약(summary)도 함께 받는다.
 * writesSummary는 요약 글을 보여 주는 화면에서만 켠다. 글이 없으면 AI를 불러 만들기 때문이다.
 */
export function useProductReviews(productId: string, petId: string | null, writesSummary = false): ProductReviewsState {
  const [loaded, setLoaded] = useState<{ productId: string; state: ProductReviewsState } | null>(null);

  useEffect(() => {
    let ignore = false;
    read(productId, petId, writesSummary)
      // 아이에 맞춘 목록을 못 받았으면 누구나 볼 수 있는 전체 목록으로 대신한다.
      .catch(() => (petId ? read(productId, null, false) : Promise.reject()))
      .then(
        (state) => {
          if (ignore) return;
          setLoaded({ productId, state });
          if (state.status !== "ready" || !state.isWriting || !petId) return;
          createReviewSummary(productId, petId)
            .catch(() => state.summary) // 요약 글만 없을 뿐이라 숫자는 그대로 둔다
            .then((summary) => {
              if (!ignore) setLoaded({ productId, state: { ...state, summary, isWriting: false } });
            });
        },
        () => {
          // 이미 보여 주던 목록이 있으면 실패로 바꾸지 않고 그대로 둔다.
          if (!ignore) setLoaded((current) => (current?.productId === productId && current.state.status === "ready" ? current : { productId, state: { status: "failed" } }));
        },
      );
    return () => {
      ignore = true;
    };
  }, [productId, petId, writesSummary]);

  // 아이 정보가 늦게 와 다시 읽는 동안에도 먼저 받은 목록을 그대로 보여 줘 깜빡이지 않게 한다.
  return loaded?.productId === productId ? loaded.state : { status: "loading" };
}
