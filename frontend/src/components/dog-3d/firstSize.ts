import type { ProductSizeVerdict } from "@/entities/product/sizeVerdict";
import type { ClothItem } from "./clothItem";

const FIRST_SIZE = "M"; // 고를 근거가 없을 때 처음 입히는 사이즈

/** 옷에 그 사이즈가 있으면 그대로, 없거나 모르면 M. M도 없으면 첫 사이즈 */
export function sizeOrDefault({ sizes }: Pick<ClothItem, "sizes">, sizeLabel: string | undefined): string {
  const has = (label: string | undefined) => sizes.find((size) => size.sizeLabel === label);
  return (has(sizeLabel) ?? has(FIRST_SIZE) ?? sizes[0]).sizeLabel;
}

/**
 * 처음 입힐 사이즈. 추천이 없으면 가장 가까운 것이나 맞는 것 중 처음 것, 그것도 없으면 예상 사이즈다.
 * 예상 사이즈가 둘이면 3D 옷에 있는 작은 것을 고른다. 판정이 없거나(null) 3D 옷에 없는 사이즈면 M이다.
 */
export function firstSize(item: Pick<ClothItem, "sizes">, verdict: ProductSizeVerdict | null): string {
  const sizeId = verdict?.recommendedSizeId ?? verdict?.closestSizeId ?? verdict?.sizes.find((size) => size.verdict === "fit")?.sizeId;
  const labels = (sizeId ? [sizeId] : verdict?.estimate?.sizeIds ?? []).map((id) => verdict?.sizes.find((size) => size.sizeId === id)?.sizeLabel);
  return sizeOrDefault(item, labels.find((label) => item.sizes.some(({ sizeLabel }) => sizeLabel === label)));
}
