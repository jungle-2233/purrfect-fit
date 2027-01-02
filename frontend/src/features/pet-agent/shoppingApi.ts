import { ApiError, apiRequest, requestApiResponse } from "@/lib/apiClient";
import type { ChatSession, ReplacementConfirmation, ShoppingRow, ShoppingTurnResponse, TableSelection, WornPreview } from "./types";
import type { SoldOutCartOption } from "./cartStock";

export function prepareStock(petId: string, { line }: SoldOutCartOption, signal: AbortSignal) {
  const { productId, optionId, quantity } = line;
  return apiRequest<{ sessionId: string }>("/api/pet-agent/stock", {
    method: "POST", body: { petId, productId, optionId, quantity }, signal,
  });
}

type ProgressKind = "changeChecked" | "catalogChecked";
export type TurnProgress =
  | ProgressKind
  | { kind: "changeChecked"; target: string }
  | { kind: "catalogChecked"; target: string; count: number };

export type TablePreview = { kind: "tablePreview"; petId: string; sessionId: string; table: ShoppingRow[] };
type PreviewEvent = { kind: "guidance"; text: string } | TablePreview;
export type TurnUpdate = TurnProgress | PreviewEvent;
export type PlaceSearchLocation = { latitude: number; longitude: number; label?: string };

type TurnEvent =
  | PreviewEvent
  | { kind: ProgressKind; target?: unknown; count?: unknown }
  | { kind: "final"; answer: ShoppingTurnResponse }
  | { kind: "error"; status: number; detail: string };

async function readTurnEvents(response: Response, onProgress: (progress: TurnUpdate) => void) {
  if (!response.body) throw new Error("응답 본문이 없습니다.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error("최종 답변 전에 연결이 끊겼습니다.");
      // 한글과 이벤트 경계 모두 네트워크 청크 사이에서 나뉠 수 있다.
      const frames = (buffer + value).split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:"))
          .map(line => line.slice(5)).join("\n");
        if (!data) continue;
        const event = JSON.parse(data) as TurnEvent;
        if (event.kind === "final") return event.answer;
        if (event.kind === "error") throw new ApiError(event.status, event.detail);
        if (event.kind === "guidance") {
          if (typeof event.text === "string" && event.text.trim()) onProgress(event);
          continue;
        }
        if (event.kind === "tablePreview") {
          if (typeof event.sessionId === "string" && event.sessionId && Array.isArray(event.table)
            && event.table.every(row => row && Array.isArray(row.cards) && Array.isArray(row.selectedIds))) {
            onProgress(event);
          }
          continue;
        }
        if (event.kind !== "changeChecked" && event.kind !== "catalogChecked") continue;

        const { kind, target, count } = event;
        if (target === undefined && count === undefined) {
          onProgress(kind);
        } else if (typeof target === "string" && target.trim()) {
          if (kind === "changeChecked") onProgress({ kind, target });
          else if (typeof count === "number" && Number.isSafeInteger(count) && count > 0) {
            onProgress({ kind, target, count });
          }
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function sendShoppingTurn(
  petId: string,
  message: string,
  signal: AbortSignal,
  sessionId?: string,
  selection?: TableSelection,
  onProgress?: (progress: TurnUpdate) => void,
  preview?: WornPreview,
  selections?: Record<string, string[]>,
  replacementConfirmation?: ReplacementConfirmation,
  placeSearchLocation?: PlaceSearchLocation,
): Promise<ShoppingTurnResponse> {
  const response = await requestApiResponse("/api/pet-agent/turns", {
    method: "POST",
    headers: { Accept: onProgress ? "text/event-stream" : "application/json" },
    body: { petId, message, sessionId, selection, preview, selections, replacementConfirmation, placeSearchLocation },
    signal,
  });
  if (onProgress && response.headers.get("content-type")?.startsWith("text/event-stream")) {
    return readTurnEvents(response, onProgress);
  }
  return response.json();
}

export function fetchChatSession(petId: string, sessionId: string, signal: AbortSignal) {
  return apiRequest<ChatSession>(
    `/api/pet-agent/sessions/${encodeURIComponent(sessionId)}?${new URLSearchParams({ petId })}`,
    { signal, cache: "no-store" },
  );
}

export function saveSelections(petId: string, sessionId: string, selections: Record<string, string[]>, signal: AbortSignal) {
  return apiRequest<Omit<ChatSession, "messages" | "activeConditions">>(
    `/api/pet-agent/sessions/${encodeURIComponent(sessionId)}/selections`,
    { method: "PUT", body: { petId, selections }, signal },
  );
}
