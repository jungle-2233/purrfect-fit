import type { MyReview, Purchase } from "./types";

const isReview = (value: unknown): value is MyReview => {
  const review = value as MyReview | null;
  return (
    [review?.id, review?.productId, review?.option, review?.purchasedOn, review?.writtenOn, review?.text].every(
      (field) => typeof field === "string",
    ) &&
    Array.isArray(review?.answers) &&
    review.answers.length > 0 &&
    review.answers.every((answer) => typeof answer === "string")
  );
};

/** 저장된 값이 깨져 있으면 그 후기만 뺀다. */
export function parseReviews(raw: string | null): MyReview[] {
  try {
    const data: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(data) ? data.filter(isReview) : [];
  } catch {
    return [];
  }
}

/** 산 상품 중 아직 후기를 쓰지 않은 것 */
export function withoutReview(purchases: Purchase[], reviews: MyReview[]): Purchase[] {
  const written = new Set(reviews.map(({ id }) => id));
  return purchases.filter(({ id }) => !written.has(id));
}
