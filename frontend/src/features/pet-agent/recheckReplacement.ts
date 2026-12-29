import { apiRequest } from "@/lib/apiClient";

export type ReplacementSession = { petId: string; sessionId: string };

export async function recheckReplacement(
  { petId, sessionId }: ReplacementSession,
  { productId, optionId }: { productId: string; optionId: string },
  signal: AbortSignal,
) {
  if (!sessionId.trim()) throw new Error("이어서 볼 대화를 찾을 수 없어요. 교체안을 다시 확인해 주세요.");

  const result = await apiRequest<{
    items: { productId: string; optionId: string; verdict: string; reason: string }[];
    basis: { remeasure: string[] };
  }>(`/api/pets/${encodeURIComponent(petId)}/recheck`, {
    method: "POST", body: { sessionId, items: [{ productId, optionId }], purchases: null }, signal,
  });

  const item = result.items.find(item => item.productId === productId && item.optionId === optionId);
  if (!item) throw new Error("교체할 옵션의 판정을 확인하지 못했어요.");
  if (item.verdict === "fit" && result.basis.remeasure.length) {
    throw new Error("다시 잰 치수를 반영한 뒤 교체안을 확인해 주세요.");
  }
  if (item.verdict !== "safe" && item.verdict !== "fit") {
    throw new Error(item.reason || "교체할 옵션의 적합성을 확인하지 못했어요.");
  }
}
