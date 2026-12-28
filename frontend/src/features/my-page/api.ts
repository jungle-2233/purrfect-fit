import { apiRequest } from "@/lib/apiClient";
import { toDateString } from "@/lib/date";
import type { MyInquiry, Purchase, SavedReview } from "./types";

type PurchaseResponse = Omit<Purchase, "id"> & { orderItemId: string };
type ReviewResponse = {
  reviewId: string;
  productId: string;
  orderItemId: string | null;
  createdAt: string;
  answers: Record<string, string> | null;
  content: string | null;
};

export type NewReview = { orderItemId: string; petId: string; answers: Record<string, string>; rating: number; content: string | null };

/** 내가 산 상품. 로그인하지 않았으면 401 오류를 던진다. */
export async function fetchPurchases(): Promise<Purchase[]> {
  const rows = await apiRequest<PurchaseResponse[]>("/api/orders/me");
  return rows.map(({ orderItemId, ...purchase }) => ({ id: orderItemId, ...purchase }));
}

export async function fetchMyReviews(): Promise<SavedReview[]> {
  const rows = await apiRequest<ReviewResponse[]>("/api/reviews/me");
  return rows.map(({ reviewId, productId, orderItemId, createdAt, answers, content }) => ({
    id: reviewId,
    productId,
    orderItemId,
    writtenOn: toDateString(new Date(createdAt)),
    answers: answers ?? {},
    text: content ?? "",
  }));
}

export async function saveMyReview(review: NewReview): Promise<void> {
  await apiRequest("/api/reviews", { method: "POST", body: review });
}

// shortcut: 문의 API가 없어 늘 빈 목록이다. API가 생기면 이 함수만 바꾼다.
export async function fetchMyInquiries(): Promise<MyInquiry[]> {
  return [];
}
