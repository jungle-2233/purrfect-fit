"use client";

import { useEffect, useState } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import { toDateString } from "@/lib/date";
import { fetchMyReviews, fetchPurchases, saveMyReview } from "../api";
import { withoutReview } from "../reviews";
import type { MyReview, Purchase } from "../types";

type Loaded = { ownerId: string; purchases: Purchase[]; reviews: MyReview[] };

/** 로그인한 사람의 후기와, 아직 후기를 쓰지 않은 구매 상품 */
export function useMyReviews() {
  const { session } = useMockSession();
  const ownerId = session?.userId ?? "guest";
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [isFailed, setIsFailed] = useState(false);

  useEffect(() => {
    let ignore = false;
    Promise.all([fetchPurchases(), fetchMyReviews(ownerId)])
      .then(([purchases, reviews]) => {
        if (!ignore) setLoaded({ ownerId, purchases, reviews });
      })
      .catch(() => {
        if (!ignore) setIsFailed(true);
      });
    return () => {
      ignore = true;
    };
  }, [ownerId]);

  // 계정이 바뀐 직후 앞 사람의 후기가 보이지 않게 한다.
  const mine = loaded?.ownerId === ownerId ? loaded : null;

  async function addReview(purchase: Purchase, answers: string[], text: string) {
    await saveMyReview(ownerId, { ...purchase, answers, text: text.trim(), writtenOn: toDateString(new Date()) });
    const reviews = await fetchMyReviews(ownerId);
    setLoaded((current) => current && { ...current, reviews });
  }

  return {
    status: isFailed ? "failed" : mine ? "ready" : "loading",
    reviews: mine?.reviews ?? [],
    writable: mine ? withoutReview(mine.purchases, mine.reviews) : [],
    addReview,
  } as const;
}
