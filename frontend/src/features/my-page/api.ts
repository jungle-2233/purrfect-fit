import { ApiError, apiRequest } from "@/lib/apiClient";
import { toDateString } from "@/lib/date";
import { dataUrlToBlob } from "@/lib/photo";
import type { MyInquiry, MyOrder, OrderedItem, Purchase, SavedReview } from "./types";

type OrderPageResponse = {
  orders: (Omit<MyOrder, "items"> & { items: (Omit<OrderedItem, "id"> & { orderItemId: string })[] })[];
  hasMore: boolean;
};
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

/** 내 주문을 최근 것부터 10건 받는다. before에 마지막 주문 번호를 넣으면 그다음을 받는다. */
export async function fetchMyOrders(before?: string, signal?: AbortSignal): Promise<{ orders: MyOrder[]; hasMore: boolean }> {
  const query = before ? `?${new URLSearchParams({ before })}` : "";
  const { orders, hasMore } = await apiRequest<OrderPageResponse>(`/api/orders${query}`, { signal });
  return {
    orders: orders.map((order) => ({ ...order, items: order.items.map(({ orderItemId, ...item }) => ({ id: orderItemId, ...item })) })),
    hasMore,
  };
}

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

/** 배송 중인 상품을 받았다고 확인한다. 되돌릴 수 없고, 그 뒤로 후기를 쓸 수 있다. */
export async function receivePurchase(orderItemId: string): Promise<void> {
  await apiRequest(`/api/orders/items/${encodeURIComponent(orderItemId)}/receive`, { method: "POST" });
}

/** 지우면 되돌릴 수 없고, 그 구매에 후기를 다시 쓸 수 있다. */
export async function deleteMyReview(reviewId: string): Promise<void> {
  await apiRequest(`/api/reviews/${encodeURIComponent(reviewId)}`, { method: "DELETE" });
}

// shortcut: 문의 API가 없어 늘 빈 목록이다. API가 생기면 이 함수만 바꾼다.
export async function fetchMyInquiries(): Promise<MyInquiry[]> {
  return [];
}
