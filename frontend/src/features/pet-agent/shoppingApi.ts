import { apiRequest } from "@/lib/apiClient";
import type { ChatSession, ShoppingTurnResponse } from "./types";

export function sendShoppingTurn(
  petId: string,
  message: string,
  signal: AbortSignal,
  sessionId?: string,
) {
  return apiRequest<ShoppingTurnResponse>("/api/pet-agent/turns", {
    method: "POST",
    body: { petId, message, sessionId },
    signal,
  });
}

export function fetchChatSession(petId: string, sessionId: string, signal: AbortSignal) {
  return apiRequest<ChatSession>(
    `/api/pet-agent/sessions/${encodeURIComponent(sessionId)}?${new URLSearchParams({ petId })}`,
    { signal },
  );
}
