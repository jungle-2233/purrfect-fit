"use client";

import { useEffect, useRef, useState } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";
import { ApiError } from "@/lib/apiClient";
import { deleteMyReview, receivePurchase, fetchMyReviews, fetchPurchases, saveMyReview, updateMyReview, type NewReview, type ReviewChange } from "../api";
import { toMyReviews, visibleState, withoutReview } from "../reviews";
import type { ReviewState } from "../types";

async function read(): Promise<ReviewState> {
  try {
    const [purchases, reviews] = await Promise.all([fetchPurchases(), fetchMyReviews()]);
    return { status: "ready", purchases, reviews };
  } catch (error) {
    return { status: error instanceof ApiError && error.status === 401 ? "login" : "failed" };
  }
}

/** 로그인한 사람의 후기와, 아직 후기를 쓰지 않은 구매 상품 */
export function useMyReviews() {
  const userId = useMockSession().session?.userId ?? null;
  // 로그아웃했는지는 강아지 정보가 이미 가려 준다. 로그인 확인 중이면 loading이다.
  const dog = useDogProfile();
  const isLoggedOut = dog.status === "ready" && dog.needsLogin;
  const [loaded, setLoaded] = useState<{ userId: string; state: ReviewState } | null>(null);
  const lastRead = useRef(0);

  useEffect(() => {
    // 로그인한 사람이 없으면 읽지 않는다. 로그아웃 요청이 끝나기 전에 읽으면 앞사람의 구매와 후기가 온다.
    if (userId === null) return;
    let ignore = false;
    read().then((state) => {
      if (!ignore) setLoaded({ userId, state });
    });
    return () => {
      ignore = true;
    };
  }, [userId]);

  const state = visibleState(userId, isLoggedOut, loaded);

  /** 서버를 바꾼 뒤 목록을 다시 읽는다. */
  async function change<T>(save: () => Promise<T>): Promise<T> {
    if (userId === null) throw new Error("로그인이 필요해요.");
    const result = await save();
    const turn = ++lastRead.current;
    const next = await read();
    // 연달아 바꾸면 먼저 시작한 읽기가 늦게 도착해 방금 바꾼 것을 되돌려 보여 줄 수 있다.
    // 가장 나중에 시작한 읽기만 쓴다.
    // 저장하는 사이 로그아웃했거나 계정이 바뀌었으면 visibleState가 이 결과를 쓰지 않는다.
    if (turn === lastRead.current) setLoaded({ userId, state: next });
    return result;
  }

  return {
    status: state.status,
    reviews: state.status === "ready" ? toMyReviews(state.reviews, state.purchases) : [],
    writable: state.status === "ready" ? withoutReview(state.purchases) : [],
    /** 올리지 못한 사진 수를 돌려준다. */
    addReview: (review: NewReview, photos: string[]) => change(() => saveMyReview(review, photos)),
    /** 지우거나 올리지 못한 사진 수를 돌려준다. */
    editReview: (reviewId: string, values: ReviewChange, removed: string[], added: string[]) =>
      change(() => updateMyReview(reviewId, values, removed, added)),
    removeReview: (reviewId: string) => change(() => deleteMyReview(reviewId)),
    receive: (orderItemId: string) => change(() => receivePurchase(orderItemId)),
  } as const;
}
