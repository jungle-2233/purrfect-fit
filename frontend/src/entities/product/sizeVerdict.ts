import { apiRequest } from "@/lib/apiClient";

/** 사이즈 판정 API의 응답. 기준은 docs/data-format/verdict.md에 있다. */
type SizeVerdictStatus = "fit" | "ambiguous" | "unfit" | "unknown";
type PartVerdict = { verdict: SizeVerdictStatus; slackCm: number | null };
export type SizeVerdict = {
  sizeId: string;
  sizeLabel: string;
  verdict: SizeVerdictStatus;
  neck: PartVerdict;
  chest: PartVerdict;
  back: PartVerdict;
};
/** 가슴둘레를 모르는 아이의 예상 사이즈. 판정이 아니라서 근거와 함께만 보여 준다. */
type SizeEstimate = {
  basis: "reviews" | "weight";
  sizeIds: string[]; // 작은 것부터 한두 개
  stage: "breed_weight" | "weight" | null; // basis가 weight면 null
  dogCount: number;
  sizeDogCount: number;
  smallDogCount: number;
  largeDogCount: number;
  hasExample: boolean;
};
export type ProductSizeVerdict = {
  verdict: SizeVerdictStatus;
  recommendedSizeId: string | null;
  closestSizeId: string | null; // 추천이 아니다. 이유와 함께만 보여 준다
  sizes: SizeVerdict[];
  estimate: SizeEstimate | null;
};

export function fetchSizeVerdict(petId: string, productId: string) {
  return apiRequest<ProductSizeVerdict>(`/api/pets/${petId}/size-verdicts/${encodeURIComponent(productId)}`, { cache: "no-store" });
}
