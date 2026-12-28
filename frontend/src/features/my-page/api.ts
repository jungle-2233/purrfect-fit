import { ApiError, apiRequest } from "@/lib/apiClient";
import { toDateString } from "@/lib/date";
import { dataUrlToBlob } from "@/lib/photo";
import type { FrequentPurchase, MyInquiry, Purchase, SavedReview } from "./types";

type PurchaseResponse = Omit<Purchase, "id"> & { orderItemId: string };
type ReviewResponse = {
  reviewId: string;
  productId: string;
  orderItemId: string | null;
  createdAt: string;
  answers: Record<string, string> | null;
  rating: number | null;
  content: string | null;
  imageUrls: string[];
  imageIds: string[];
};

/** 고칠 수 있는 값. 상품, 강아지, 구매는 바꿀 수 없다. */
export type ReviewChange = { answers: Record<string, string>; rating: number; content: string | null };

export type NewReview = { orderItemId: string; petId: string; answers: Record<string, string>; rating: number; content: string | null };

/** 내가 산 상품. 로그인하지 않았으면 401 오류를 던진다. */
export async function fetchPurchases(): Promise<Purchase[]> {
  const rows = await apiRequest<PurchaseResponse[]>("/api/orders/me");
  return rows.map(({ orderItemId, ...purchase }) => ({ id: orderItemId, ...purchase }));
}

export async function fetchMyReviews(): Promise<SavedReview[]> {
  const rows = await apiRequest<ReviewResponse[]>("/api/reviews/me");
  return rows.map(({ reviewId, productId, orderItemId, createdAt, answers, rating, content, imageUrls, imageIds }) => ({
    id: reviewId,
    productId,
    orderItemId,
    writtenOn: toDateString(new Date(createdAt)),
    answers: answers ?? {},
    rating,
    text: content ?? "",
    imageUrls,
    imageIds,
  }));
}

/**
 * 후기를 저장한 뒤 사진(줄인 사진의 data URL)을 한 장씩 올린다.
 * 올리지 못한 사진 수를 돌려준다. 그때도 후기와 나머지 사진은 저장돼 있다.
 */
export async function saveMyReview(review: NewReview, photos: string[]): Promise<number> {
  const { reviewId } = await apiRequest<ReviewResponse>("/api/reviews", { method: "POST", body: review });
  return uploadPhotos(reviewId, photos);
}

/** 사진(줄인 사진의 data URL)을 한 장씩 올리고, 올리지 못한 수를 돌려준다. */
async function uploadPhotos(reviewId: string, photos: string[]): Promise<number> {
  let failed = 0;
  for (const photo of photos) {
    const body = new FormData();
    body.append("file", dataUrlToBlob(photo), "photo.jpg");
    try {
      await apiRequest(`/api/reviews/${encodeURIComponent(reviewId)}/images`, { method: "POST", body });
    } catch (error) {
      console.error("후기 사진을 올리지 못했어요.", error);
      failed += 1;
    }
  }
  return failed;
}

/**
 * 후기를 고친 뒤 뺀 사진을 지우고 더한 사진을 올린다. removed는 저장된 사진의 번호, added는 data URL이다.
 * 지우거나 올리지 못한 사진 수를 돌려준다. 그때도 후기와 나머지 사진은 저장돼 있다.
 */
export async function updateMyReview(reviewId: string, change: ReviewChange, removed: string[], added: string[]): Promise<number> {
  const url = `/api/reviews/${encodeURIComponent(reviewId)}`;
  await apiRequest(url, { method: "PATCH", body: change });
  let failed = 0;
  for (const imageId of removed) {
    try {
      await apiRequest(`${url}/images/${encodeURIComponent(imageId)}`, { method: "DELETE" });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) continue; // 다른 창에서 먼저 지웠다
      console.error("후기 사진을 지우지 못했어요.", error);
      failed += 1;
    }
  }
  return failed + (await uploadPhotos(reviewId, added));
}

/** 지우면 되돌릴 수 없고, 그 구매에 후기를 다시 쓸 수 있다. */
export async function deleteMyReview(reviewId: string): Promise<void> {
  await apiRequest(`/api/reviews/${encodeURIComponent(reviewId)}`, { method: "DELETE" });
}

// shortcut: 주문 기록이 거의 없어 화면 확인용 예시를 함께 보여 준다. 주문 API가 생기면 이 함수와 화면의 "예시" 표시를 지운다.
export async function fetchFrequentExamples(): Promise<FrequentPurchase[]> {
  return [
    { productId: "49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf", option: "45g", times: 4, lastOn: "2026-12-18", isExample: true },
    { productId: "a0b5c680-d5bd-4dda-aabe-c6992958610e", option: "20g", times: 3, lastOn: "2026-12-12", isExample: true },
    { productId: "196f2992-c674-406e-88fe-27974e82c5f3", option: "1.3kg", times: 2, lastOn: "2026-12-18", isExample: true },
    { productId: "9a2c2ed3-1763-4c66-8560-1b4aca85c5db", option: "15g×4p", times: 2, lastOn: "2026-12-05", isExample: true },
  ];
}

// shortcut: 문의 API가 없어 예시 문의를 돌려준다. API가 생기면 이 함수를 바꾸고 화면의 "예시" 표시를 지운다.
export async function fetchMyInquiries(): Promise<MyInquiry[]> {
  return [
    {
      id: "inquiry-1", productId: "310964d8-623b-406e-8e6c-61180748e307", question: "하네스 위에 입혀도 되나요?", askedOn: "2026-12-21",
      answer: "네, 등 가운데에 연결부가 있어서 하네스 위에 입힐 수 있어요.",
    },
    { id: "inquiry-2", productId: "196f2992-c674-406e-88fe-27974e82c5f3", question: "원료에 닭이 들어가나요?", askedOn: "2026-12-23", answer: null },
  ];
}
