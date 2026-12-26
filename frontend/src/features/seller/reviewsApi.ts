import { apiRequest } from "@/lib/apiClient";
import type {
  ReplyReviewPayload,
  SellerReviewItem,
  SellerReviewsResponse,
} from "./reviewsTypes";

export function fetchSellerReviews(): Promise<SellerReviewsResponse> {
  return apiRequest<SellerReviewsResponse>("/api/seller/reviews", {
    cache: "no-store",
  });
}

export function replySellerReview(
  reviewId: string,
  payload: ReplyReviewPayload,
): Promise<SellerReviewItem> {
  return apiRequest<SellerReviewItem>(`/api/seller/reviews/${reviewId}/reply`, {
    method: "POST",
    body: payload,
  });
}
