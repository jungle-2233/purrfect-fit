import type { SellerProductCategory } from "./types";

export type SellerNoticeGroup = "clothes" | "food";

export interface SellerCategoryConfig {
  code: SellerProductCategory;
  label: string;
  noticeGroup: SellerNoticeGroup;
  subCategories: readonly string[];
}

export const SELLER_CATEGORIES: readonly SellerCategoryConfig[] = [
  {
    code: "clothes",
    label: "의류·패션",
    noticeGroup: "clothes",
    subCategories: ["패딩·코트", "조끼", "티셔츠·후드", "올인원", "쿨소재", "신발", "모자·스카프·액세서리"],
  },
  {
    code: "outdoor",
    label: "산책·외출",
    noticeGroup: "clothes",
    subCategories: ["하네스(가슴줄)", "목줄", "리드줄", "이동장·가방", "유모차·카시트"],
  },
  {
    code: "food",
    label: "사료",
    noticeGroup: "food",
    subCategories: ["건식", "소프트", "습식(주식캔·파우치)", "화식·생식", "에어·동결건조", "처방식"],
  },
  {
    code: "snack",
    label: "간식",
    noticeGroup: "food",
    subCategories: ["덴탈껌", "수제간식", "육포·저키·사사미", "동결·건조", "트릿·필렛", "스틱·우유·음료"],
  },
  {
    code: "health",
    label: "영양제·건강",
    noticeGroup: "food",
    subCategories: ["유산균", "관절·뼈", "피부·모질", "눈·귀", "구강"],
  },
  {
    code: "hygiene",
    label: "위생·배변·목욕",
    noticeGroup: "clothes",
    subCategories: ["배변패드", "배변봉투", "샴푸·린스", "물티슈·탈취제"],
  },
  {
    code: "living",
    label: "리빙·식기",
    noticeGroup: "clothes",
    subCategories: ["식기·급수기", "방석·하우스", "매트·계단", "보관함"],
  },
  {
    code: "toy",
    label: "장난감·훈련",
    noticeGroup: "clothes",
    subCategories: ["노즈워크", "봉제·인형", "로프·터그", "클리커·훈련용품"],
  },
] as const;

const CATEGORY_CONFIG_MAP: Record<SellerProductCategory, SellerCategoryConfig> = Object.fromEntries(
  SELLER_CATEGORIES.map((item) => [item.code, item]),
) as Record<SellerProductCategory, SellerCategoryConfig>;

export function isSellerProductCategory(value: string): value is SellerProductCategory {
  return value in CATEGORY_CONFIG_MAP;
}

export function getSellerCategoryLabel(category: string): string {
  if (isSellerProductCategory(category)) {
    return CATEGORY_CONFIG_MAP[category].label;
  }
  return category;
}

export function getSellerNoticeGroup(category: string): SellerNoticeGroup {
  if (isSellerProductCategory(category)) {
    return CATEGORY_CONFIG_MAP[category].noticeGroup;
  }
  return "clothes";
}

export function getSellerSubCategories(category: SellerProductCategory): readonly string[] {
  return CATEGORY_CONFIG_MAP[category].subCategories;
}

export function formatSellerCategoryPath(category: string, categoryDetail?: string | null): string {
  const topLabel = getSellerCategoryLabel(category);
  const detail = categoryDetail?.trim();
  if (!detail) return topLabel;
  if (detail.includes(">")) return detail;
  return `${topLabel} > ${detail}`;
}
