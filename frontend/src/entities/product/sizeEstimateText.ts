import { stageText } from "@/entities/review/reviewSummary";
import type { ProductSizeVerdict } from "./sizeVerdict";

export type SizeEstimateText = { size: string; reason: string; hint: string };

/** 가슴둘레를 모르는 아이의 예상 사이즈와 그 근거. 판정이 아니므로 "추천"이나 "맞아요"라고 쓰지 않는다. 없으면 null이다. */
export function sizeEstimateText({ estimate, sizes }: Pick<ProductSizeVerdict, "estimate" | "sizes">): SizeEstimateText | null {
  if (!estimate) return null;
  const labels = sizes.filter(({ sizeId }) => estimate.sizeIds.includes(sizeId)).map(({ sizeLabel }) => sizeLabel);
  const size = `예상 사이즈 ${labels.join("~")}`;
  const hint = "가슴둘레를 재면 더 정확해요";
  if (!estimate.stage) return { size, reason: "몸무게로 어림한 예상 사이즈예요", hint };
  // 많이 골랐어도 작거나 컸다는 답이 있으면 숨기지 않고 함께 말한다.
  const misfits = ([[estimate.smallDogCount, "작았어요"], [estimate.largeDogCount, "컸어요"]] as const)
    .flatMap(([count, label]) => (count > 0 ? [` · ${label} ${count}마리`] : [])).join("");
  return {
    size,
    reason: `${stageText(estimate.stage)} 아이 ${estimate.dogCount}마리 중 ${estimate.sizeDogCount}마리가 고른 사이즈예요${misfits}${estimate.hasExample ? " · 예시 후기" : ""}`,
    hint,
  };
}
