import type { PurchaseProduct } from "@/entities/product/api";

export type SizeRow = PurchaseProduct["sizes"][number];

const NO_MEASURES = {
  neckMinCm: null, neckCm: null, chestMinCm: null, chestCm: null, backMinCm: null, backCm: null, sleeveCm: null, widthCm: null,
};

/** 비교표의 줄. 사이즈표가 없으면 옵션 이름에서 사이즈만 읽고 치수는 비워 둔다. 사이즈도 모르면 빈 줄 하나를 준다. */
export function sizeRows({ sizes, options }: { sizes: SizeRow[]; options: { name: string }[] }): SizeRow[] {
  if (sizes.length > 0) return sizes;
  // 예: "M", "[품절] 2XL", "딥베이지 SM"
  const labels = options.flatMap(({ name }) => name.trim().match(/(?:^|\s)(\d*X*[SL]|SM|M)$/i)?.[1].toUpperCase() ?? []);
  return [...new Set(labels.length > 0 ? labels : ["—"])].map((sizeLabel) => ({ sizeId: sizeLabel, sizeLabel, ...NO_MEASURES }));
}
