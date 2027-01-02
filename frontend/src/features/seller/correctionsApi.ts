import { apiRequest } from "@/lib/apiClient";
import type { SizeRow } from "./productTypes";

/** 확인을 기다리는 치수 보정 제안 */
export type FitCorrection = {
  correctionId: string;
  productId: string;
  productName: string;
  isShoes: boolean;
  evidence: string;
  /** 지금 저장된 치수 */
  row: SizeRow;
  /** 바꾸자는 치수. null이면 후기만으로는 어디가 안 맞는지 모르는 제안이다. */
  part: "neck" | "chest" | "back" | null;
  proposed: string | null;
};

/** 처리한 제안 */
export type ResolvedCorrection = {
  correctionId: string;
  productId: string;
  productName: string;
  sizeLabel: string | null;
  status: "approved" | "modified" | "rejected";
  before: string | null;
  after: string | null;
  resolvedAt: string | null;
};

export type FitCorrectionList = {
  corrections: FitCorrection[];
  resolved: ResolvedCorrection[];
  /** 상품마다 작거나 컸다는 후기 수 */
  issues: { productId: string; small: number; large: number }[];
};

export function fetchCorrections(): Promise<FitCorrectionList> {
  return apiRequest("/api/seller/corrections", { cache: "no-store" });
}

/** row의 치수로 바꾼다. null이면 지금 치수를 그대로 둔다. */
export function decideCorrection(correctionId: string, row: SizeRow | null): Promise<void> {
  return apiRequest(`/api/seller/corrections/${correctionId}`, { method: "PUT", body: { row } });
}
