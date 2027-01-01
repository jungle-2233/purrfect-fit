import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/apiClient";
import { getMyReviews, postReview, type OwnReview } from "../api";

export function useReviews<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [result, setResult] = useState<{ data: T } | { error: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    load(signal).then(data => {
      if (!signal.aborted) setResult({ data });
    }).catch(error => {
      if (!signal.aborted) setResult({ error: error instanceof ApiError && error.status === 401
        ? "로그인이 필요해요." : "후기를 불러오지 못했어요." });
    });
    return () => controller.abort();
  }, [load, attempt]);
  function retry() {
    setResult(undefined);
    setAttempt(value => value + 1);
  }
  return { result, retry };
}

export function useReviewSubmit(reservationId: string) {
  const [saved, setSaved] = useState<OwnReview>();
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);

  async function save(rating: number, text: string) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setMessage("");
    try {
      const review = await postReview(reservationId, rating, text);
      setSaved(review);
      setMessage("후기를 등록했어요.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        // 다른 탭에서 먼저 작성했거나 등록 응답만 유실된 경우를 확인한다.
        const mine = await getMyReviews("all", new AbortController().signal).catch(() => null);
        const existing = mine?.reviews.find(row => row.reservationId === reservationId);
        if (existing) {
          setSaved(existing);
          setMessage("이미 후기를 남긴 예약이에요.");
          return;
        }
      }
      setMessage(error instanceof ApiError ? error.message : "등록 결과를 확인하지 못했어요. 다시 시도해 주세요.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return { save, saved, saving, message };
}
