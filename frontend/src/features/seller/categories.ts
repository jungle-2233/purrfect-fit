/** 카테고리 이름은 서버가 공통코드에서 읽어 준다. */
export function formatSellerCategoryPath(categoryName: string, categoryDetail?: string | null): string {
  const detail = categoryDetail?.trim();
  if (!detail) return categoryName;
  if (detail.includes(">")) return detail;
  return `${categoryName} > ${detail}`;
}
