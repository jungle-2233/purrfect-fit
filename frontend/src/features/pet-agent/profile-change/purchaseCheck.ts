import { apiRequest } from "@/lib/apiClient";
import type { PetChange, Talk } from "./changesApi";

export type Purchase = {
  productId: string;
  optionId: string;
  name: string | null;
  purchasedOn: string | null; // YYYY-MM-DD
  verdict: string;
  reason: string;
};
export type PurchaseCheck = { risky: Purchase[]; unknown: Purchase[]; uncheckedCount: number };

/** 이번 대화에서 말한 알레르기. 이 값이 바뀔 때만 지난 구매를 다시 확인한다. */
export const allergyKeyOf = (rows: PetChange[]) =>
  rows.filter(({ kind }) => kind === "allergy").map(({ name }) => name).sort().join(",");

/** 최근에 산 먹거리를 저장 전 알레르기까지 넣어 다시 판정한다. */
export async function checkPurchases({ petId, sessionId }: Talk, signal: AbortSignal): Promise<PurchaseCheck> {
  const { purchases, uncheckedCount } = await apiRequest<{ purchases: Purchase[]; uncheckedCount: number }>(
    `/api/pets/${encodeURIComponent(petId)}/recheck`,
    { method: "POST", body: { sessionId, purchases: "food" }, signal },
  );
  return {
    risky: purchases.filter(({ verdict }) => verdict === "has"),
    unknown: purchases.filter(({ verdict }) => verdict === "unknown"),
    uncheckedCount,
  };
}
