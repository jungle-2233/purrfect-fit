import { apiRequest } from "@/lib/apiClient";
import type { ProductSizeVerdict, ProductSnackVerdict } from "./types";

export function fetchSizeVerdict(petId: string, productId: string) {
  return apiRequest<ProductSizeVerdict>(`/api/pets/${petId}/size-verdicts/${encodeURIComponent(productId)}`, { cache: "no-store" });
}

export function fetchSnackVerdict(petId: string, productId: string) {
  return apiRequest<ProductSnackVerdict>(`/api/pets/${petId}/snack-verdicts/${encodeURIComponent(productId)}`, { cache: "no-store" });
}
