import { ApiError, apiRequest } from "@/lib/apiClient";
import type { VetConsult, VetConsults } from "./consultTypes";

const CONSULTS = "/api/seller/consults";

/** 서버가 한 번에 주는 가장 많은 수 */
export const CONSULT_LIMIT = 50;

/** 병원으로 입점한다. */
export function openHospital(body: { name: string; vetName: string; licenseNumber: string }): Promise<void> {
  return apiRequest(`${CONSULTS}/hospital`, { method: "POST", body });
}

/** 상담에 답할 수 있는 병원 계정이 아니면 null */
export async function fetchVetConsults(): Promise<VetConsults | null> {
  const read = (view: keyof VetConsults) =>
    apiRequest<VetConsult[]>(`${CONSULTS}?view=${view}&limit=${CONSULT_LIMIT}`, { cache: "no-store" });
  try {
    const open = await read("open");
    return { open, mine: await read("mine") };
  } catch (reason) {
    if (reason instanceof ApiError && reason.status === 403) return null;
    throw reason;
  }
}

export function claimConsult(consultId: string): Promise<VetConsult> {
  return apiRequest(`${CONSULTS}/${consultId}/claim`, { method: "POST" });
}

/** 첫 답변을 이미 보낸 상담이면 추가 질문에 답한다. */
export function sendAnswer({ consultId, vetAnswer }: VetConsult, answer: string): Promise<VetConsult> {
  const action = vetAnswer === null ? "answer" : "follow-up-answer";
  return apiRequest(`${CONSULTS}/${consultId}/${action}`, { method: "POST", body: { answer } });
}
