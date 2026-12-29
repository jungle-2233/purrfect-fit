import { apiRequest } from "@/lib/apiClient";
import type { ChatSession, ShoppingTurnResponse, TableSelection } from "./types";
import type { SoldOutCartOption } from "./cartStock";

export function prepareStock(petId: string, { line }: SoldOutCartOption, signal: AbortSignal) {
  const { productId, optionId, quantity } = line;
  return apiRequest<{ sessionId: string }>("/api/pet-agent/stock", {
    method: "POST", body: { petId, productId, optionId, quantity }, signal,
  });
}

export function sendShoppingTurn(
  petId: string,
  message: string,
  signal: AbortSignal,
  sessionId?: string,
  selection?: TableSelection,
) {
  return apiRequest<ShoppingTurnResponse>("/api/pet-agent/turns", {
    method: "POST",
    body: { petId, message, sessionId, selection },
    signal,
  });
}

export function fetchChatSession(petId: string, sessionId: string, signal: AbortSignal) {
  return apiRequest<ChatSession>(
    `/api/pet-agent/sessions/${encodeURIComponent(sessionId)}?${new URLSearchParams({ petId })}`,
    { signal },
  );
}
