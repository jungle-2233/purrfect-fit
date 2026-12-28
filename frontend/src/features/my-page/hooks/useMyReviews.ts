"use client";

import { useEffect, useState } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import { ApiError } from "@/lib/apiClient";
import { fetchMyReviews, fetchPurchases, saveMyReview, type NewReview } from "../api";
import { toMyReviews, withoutReview } from "../reviews";
import type { Purchase, SavedReview } from "../types";

type State =
  | { status: "loading" | "failed" | "login" }
  | { status: "ready"; purchases: Purchase[]; reviews: SavedReview[] };

const LOADING: State = { status: "loading" };

async function read(): Promise<State> {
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
  const [loaded, setLoaded] = useState<{ userId: string | null; state: State } | null>(null);

  useEffect(() => {
    let ignore = false;
    read().then((state) => {
      if (!ignore) setLoaded({ userId, state });
    });
    return () => {
      ignore = true;
    };
  }, [userId]);

  // 계정이 바뀐 직후 앞 사람의 후기가 보이지 않게 한다.
  const state = loaded?.userId === userId ? loaded.state : LOADING;

  async function addReview(review: NewReview) {
    await saveMyReview(review);
    const next = await read();
    setLoaded({ userId, state: next });
  }

  return {
    status: state.status,
    reviews: state.status === "ready" ? toMyReviews(state.reviews, state.purchases) : [],
    writable: state.status === "ready" ? withoutReview(state.purchases) : [],
    addReview,
  } as const;
}
