import { apiRequest } from "@/lib/apiClient";
import type { Quote, QuotePlace, QuoteRequest, ReservationReceipt, ReservationRequest } from "./quote";

function placePath(placeId: string) {
  return `/api/places/${encodeURIComponent(placeId)}`;
}

export function fetchQuotePlace(placeId: string, signal: AbortSignal) {
  return apiRequest<QuotePlace>(placePath(placeId), { signal, skipRefresh: true, cache: "no-store" });
}

export function fetchPlaceQuote(placeId: string, body: QuoteRequest, signal: AbortSignal) {
  return apiRequest<Quote>(placePath(placeId) + "/quote", { method: "POST", body, signal });
}

export function createReservation(body: ReservationRequest) {
  return apiRequest<ReservationReceipt>("/api/reservations", { method: "POST", body });
}
