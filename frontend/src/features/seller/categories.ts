export const CATEGORY_LABELS: Record<string, string> = {
  clothes: "의류·패션",
  outdoor: "산책·외출",
  food: "사료",
  snack: "간식",
  health: "영양제·건강",
  hygiene: "위생·배변·목욕",
  living: "리빙·식기",
  toy: "장난감·훈련",
};

export function formatSellerCategoryPath(category: string, categoryDetail?: string | null): string {
  const topLabel = CATEGORY_LABELS[category] ?? category;
  const detail = categoryDetail?.trim();
  if (!detail) return topLabel;
  if (detail.includes(">")) return detail;
  return `${topLabel} > ${detail}`;
}
