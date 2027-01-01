import { apiRequest } from "@/lib/apiClient";
import type { Kind, ReviewRow } from "./types";

export type ReviewSort = "recent" | "high" | "low";
export type Filter = "all" | Kind;
type PublicReview = {
  placeReviewId: string;
  serviceName: string;
  serviceType: Kind;
  rating: number;
  content: string;
  createdAt: string;
};
export type OwnReview = PublicReview & {
  reservationId: string;
  placeId: string;
  placeName: string;
  petName: string;
};
type PlacePage = {
  placeId: string;
  averageRating: number | null;
  reviewCount: number;
  ratingDistribution: Record<number, number>;
  page: number;
  pageSize: number;
  reviews: PublicReview[];
};

export function getPlaceReviews(placeId: string, sort: ReviewSort, page: number, signal: AbortSignal) {
  const query = new URLSearchParams({ sort, page: String(page), pageSize: "10" });
  return apiRequest<PlacePage>(`/api/places/${encodeURIComponent(placeId)}/reviews?${query}`, {
    signal, cache: "no-store", skipRefresh: true,
  });
}

export function getMyReviews(filter: Filter, signal: AbortSignal) {
  const query = filter === "all" ? "" : "?serviceType=" + filter;
  return apiRequest<{ reviews: OwnReview[]; reviewCount: number }>("/api/me/place-reviews" + query, {
    signal, cache: "no-store",
  });
}

export function postReview(reservationId: string, rating: number, content: string) {
  return apiRequest<OwnReview>(`/api/reservations/${encodeURIComponent(reservationId)}/review`, {
    method: "POST", body: { rating, content: content.trim() },
  });
}

const date = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium" });

export function publicRow(review: PublicReview): ReviewRow {
  return {
    key: review.placeReviewId, kind: review.serviceType, service: review.serviceName,
    name: "익명", body: review.content, date: date.format(new Date(review.createdAt)),
    rating: review.rating, placeName: "", href: "",
  };
}

export function ownRow(review: OwnReview): ReviewRow {
  return {
    ...publicRow(review), mine: true, name: review.petName, placeName: review.placeName,
    href: "/nearby/" + encodeURIComponent(review.placeId) + "#reviews",
  };
}
