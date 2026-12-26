import { getSellerNoticeGroup, type SellerNoticeGroup } from "./categories";
import type { SellerProductDetail, SellerSpecCell } from "./types";

export interface NoticeFieldSpec {
  key: string;
  label: string;
  placeholder: string;
  required: boolean;
}

export const CLOTHES_NOTICE_FIELDS: readonly NoticeFieldSpec[] = [
  { key: "material", label: "제품 소재", placeholder: "예: 겉감 폴리에스터 100%, 안감 면 100%", required: true },
  { key: "origin", label: "제조국", placeholder: "예: 대한민국", required: true },
  { key: "manufacturer", label: "제조자(수입자)", placeholder: "예: (주)도그아이", required: true },
  { key: "careMethod", label: "세탁방법 및 취급시 주의사항", placeholder: "예: 미온수 중성세제 손세탁, 건조기 금지", required: true },
  { key: "color", label: "색상", placeholder: "예: 오트밀, 네이비", required: false },
  { key: "size", label: "치수", placeholder: "예: S, M, L (상세 실측표 기준)", required: false },
  { key: "manufactureDate", label: "제조연월", placeholder: "예: 2026년 03월", required: false },
  { key: "asContact", label: "A/S 책임자와 전화번호", placeholder: "예: 도그아이 고객센터 02-1234-5678", required: false },
  { key: "kcNotice", label: "품질보증기준 · KC 인증", placeholder: "예: 관련 법 및 소비자분쟁해결기준 준수 / 비대상", required: false },
];

export const FOOD_NOTICE_FIELDS: readonly NoticeFieldSpec[] = [
  { key: "origin", label: "원산지(제조국)", placeholder: "예: 대한민국", required: true },
  { key: "manufacturer", label: "제조업자(수입업자)", placeholder: "예: 뽀시래기 펫푸드", required: true },
  { key: "expirationDate", label: "유통기한 · 소비기한", placeholder: "예: 제조일로부터 18개월", required: true },
  { key: "storageMethod", label: "보관 방법", placeholder: "예: 직사광선을 피하고 서늘한 곳에 밀봉 보관", required: true },
  { key: "ingredients", label: "원료명(사용 원료)", placeholder: "예: 연어 45%, 고구마 28%, 완두콩", required: false },
  { key: "nutrition", label: "등록성분량(영양성분)", placeholder: "예: 조단백 28% 이상, 조지방 14% 이상", required: false },
  { key: "feedType", label: "사료의 명칭 · 형태", placeholder: "예: 애완동물용 배합사료(건식)", required: false },
  { key: "registrationNo", label: "사료제조업 등록번호", placeholder: "예: 제2026-경기-0041호", required: false },
];

export const FORBIDDEN_RETURN_PHRASES: readonly string[] = [
  "단순변심 반품 불가",
  "개봉 후 무조건 반품 불가",
  "전액 구매자 부담",
];

const FORBIDDEN_NOTICE_REFERENCES: readonly string[] = ["상세설명참조", "상세페이지참조"];

export function hasForbiddenReferenceNotice(value: string): boolean {
  const compact = value.replace(/\s+/g, "");
  return FORBIDDEN_NOTICE_REFERENCES.some((phrase) => compact.includes(phrase));
}

export interface FlatTimesTwoResult {
  hasAnomaly: boolean;
  expectedTotal: number | null;
  reason: string | null;
}

export function detectFlatTimesTwoAnomaly(
  flatCm: number | null | undefined,
  totalCm: number | null | undefined,
): FlatTimesTwoResult {
  if (
    flatCm === null ||
    flatCm === undefined ||
    totalCm === null ||
    totalCm === undefined ||
    !Number.isFinite(flatCm) ||
    !Number.isFinite(totalCm) ||
    flatCm <= 0 ||
    totalCm <= 0
  ) {
    return { hasAnomaly: false, expectedTotal: null, reason: null };
  }

  const expectedTotal = Math.round(flatCm * 2 * 10) / 10;
  const hasAnomaly = Math.abs(expectedTotal - totalCm) > 0.05;

  return {
    hasAnomaly,
    expectedTotal,
    reason: hasAnomaly ? `단면 ${flatCm}×2=${expectedTotal} ≠ ${totalCm}` : null,
  };
}

export function findForbiddenReturnPhrases(returnNotice: string): string[] {
  const compact = returnNotice.replace(/\s+/g, "");
  if (!compact) return [];

  return FORBIDDEN_RETURN_PHRASES.filter((phrase) => compact.includes(phrase.replace(/\s+/g, "")));
}

export function getNoticeFieldsForGroup(noticeGroup: SellerNoticeGroup): readonly NoticeFieldSpec[] {
  return noticeGroup === "food" ? FOOD_NOTICE_FIELDS : CLOTHES_NOTICE_FIELDS;
}

export interface NoticeValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateNoticeInfo(
  noticeGroup: SellerNoticeGroup,
  noticeInfo: Record<string, string>,
): NoticeValidationResult {
  const fields = getNoticeFieldsForGroup(noticeGroup);
  const errors: Record<string, string> = {};

  for (const field of fields) {
    const trimmed = (noticeInfo[field.key] ?? "").trim();

    if (field.required && !trimmed) {
      errors[field.key] = `${field.label} 항목을 입력해 주세요.`;
      continue;
    }

    if (trimmed && hasForbiddenReferenceNotice(trimmed)) {
      errors[field.key] = `'상세설명 참조'·'상세페이지 참조'는 입력할 수 없어요. ${field.label} 정보를 직접 입력해 주세요.`;
    }
  }

  for (const [key, rawValue] of Object.entries(noticeInfo)) {
    if (errors[key]) continue;
    const trimmed = (rawValue ?? "").trim();
    if (trimmed && hasForbiddenReferenceNotice(trimmed)) {
      errors[key] = "'상세설명 참조'·'상세페이지 참조'는 입력할 수 없어요. 구체적인 정보를 입력해 주세요.";
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function countUnresolvedSpecCells(specCells: readonly SellerSpecCell[]): number {
  return specCells.filter(
    (cell) => cell.cellStatus === "pending_anomaly" || cell.cellStatus === "pending_low_confidence",
  ).length;
}

export interface PublishValidationResult {
  valid: boolean;
  fieldErrors: Record<string, string>;
  summaryErrors: string[];
}

export function validateProductForPublish(detail: SellerProductDetail): PublishValidationResult {
  const fieldErrors: Record<string, string> = {};
  const summaryErrors: string[] = [];

  if (!detail.name.trim()) {
    fieldErrors.name = "상품명을 입력해 주세요.";
    summaryErrors.push("상품명을 입력해 주세요.");
  }
  if (!detail.brand.trim()) {
    fieldErrors.brand = "브랜드명을 입력해 주세요.";
    summaryErrors.push("브랜드명을 입력해 주세요.");
  }
  if (!Number.isFinite(detail.price) || detail.price <= 0) {
    fieldErrors.price = "판매가는 1원 이상으로 입력해 주세요.";
    summaryErrors.push("판매가는 1원 이상으로 입력해 주세요.");
  }
  if (!detail.imageUrl.trim()) {
    fieldErrors.imageUrl = "대표 이미지 경로를 입력해 주세요.";
    summaryErrors.push("대표 이미지 경로를 입력해 주세요.");
  }

  const noticeGroup = getSellerNoticeGroup(detail.category);
  if (noticeGroup === "food") {
    if (!detail.rawIngredients?.trim()) {
      fieldErrors.rawIngredients = "사료·간식 상품은 원료/성분 원문을 입력해 주세요.";
      summaryErrors.push("원료/성분 원문을 입력해 주세요.");
    }
  } else if (detail.category === "clothes" || detail.category === "outdoor") {
    if (detail.sizes.length === 0 || detail.sizes.some((size) => !size.sizeLabel.trim())) {
      fieldErrors.sizes = "최소 1개 이상의 사이즈 행과 사이즈 라벨을 입력해 주세요.";
      summaryErrors.push("사이즈표에 최소 1개 이상의 사이즈를 입력해 주세요.");
    }
  }

  if (detail.options.length === 0 || detail.options.some((opt) => !opt.name.trim())) {
    fieldErrors.options = "판매 옵션을 1개 이상 입력해 주세요.";
    summaryErrors.push("판매 옵션을 1개 이상 입력해 주세요.");
  }

  const unresolvedCount = countUnresolvedSpecCells(detail.specCells);
  if (unresolvedCount > 0) {
    fieldErrors.specCells = `AI 예외 검수 미해결 셀 ${unresolvedCount}건을 먼저 확정하거나 미기재 유지로 처리해 주세요.`;
    summaryErrors.push(fieldErrors.specCells);
  }

  const noticeResult = validateNoticeInfo(noticeGroup, detail.noticeInfo);
  if (!noticeResult.valid) {
    for (const [key, message] of Object.entries(noticeResult.errors)) {
      fieldErrors[`notice.${key}`] = message;
    }
    summaryErrors.push(`상품정보제공고시 필수 항목 ${Object.keys(noticeResult.errors).length}건을 확인해 주세요.`);
  }

  const forbiddenPhrases = findForbiddenReturnPhrases(detail.shippingPolicy.returnNotice);
  if (forbiddenPhrases.length > 0) {
    fieldErrors.returnNotice = `반품·교환 안내에 금지 문구(${forbiddenPhrases.join(", ")})를 포함할 수 없어요.`;
    summaryErrors.push(fieldErrors.returnNotice);
  }
  if (!detail.shippingPolicy.courier.trim()) {
    fieldErrors.courier = "기본 택배사를 입력해 주세요.";
    summaryErrors.push("기본 택배사를 입력해 주세요.");
  }

  return {
    valid: summaryErrors.length === 0,
    fieldErrors,
    summaryErrors,
  };
}
