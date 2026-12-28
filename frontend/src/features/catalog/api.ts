import { apiRequest } from "@/lib/apiClient";
import type { ProductReviews, ProductSizeVerdict, ProductSnackVerdict } from "./types";

export function fetchSizeVerdict(petId: string, productId: string) {
  return apiRequest<ProductSizeVerdict>(`/api/pets/${petId}/size-verdicts/${encodeURIComponent(productId)}`, { cache: "no-store" });
}

export function fetchSnackVerdict(petId: string, productId: string) {
  return apiRequest<ProductSnackVerdict>(`/api/pets/${petId}/snack-verdicts/${encodeURIComponent(productId)}`, { cache: "no-store" });
}

// shortcut: 최근 100개까지만 받는다. 후기가 그보다 많아지면 더 보기를 만든다.
export function fetchProductReviews(productId: string) {
  return apiRequest<ProductReviews>(`/api/products/${encodeURIComponent(productId)}/reviews?limit=100`, { cache: "no-store", skipRefresh: true });
}
