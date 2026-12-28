import { CHOICES } from "@/entities/review/answers";
import type { ProductReview } from "./types";

/** 같은 아이가 쓴 후기는 한 마리로 센다. 아이를 모르는 후기는 후기 하나를 한 마리로 센다. */
export function countDogs(reviews: ProductReview[]): number {
  return new Set(reviews.map(({ petId, reviewId }) => petId ?? reviewId)).size;
}

/** 후기들이 답한 첫 질문(사이즈, 먹은 정도, 만족도 순)의 답별 마리 수. 답한 후기가 없으면 null이다. */
export function answerCounts(reviews: ProductReview[]): { label: string; count: number }[] | null {
  const name = Object.keys(CHOICES).find((key) => reviews.some(({ answers }) => answers?.[key]));
  if (!name) return null;
  return CHOICES[name].map(({ code, label }) => ({
    label,
    count: countDogs(reviews.filter(({ answers }) => answers?.[name] === code)),
  }));
}
