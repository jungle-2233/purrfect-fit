import { apiRequest } from "@/lib/apiClient";
import type { ProductSnackVerdict } from "./types";

export function fetchSnackVerdict(petId: string, productId: string) {
  return apiRequest<ProductSnackVerdict>(`/api/pets/${petId}/snack-verdicts/${encodeURIComponent(productId)}`, { cache: "no-store" });
}
