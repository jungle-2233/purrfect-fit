const FIELD_LABEL_MAP: Record<string, string> = {
  belly_cm: "배 길이",
  chest_cm: "가슴둘레",
  neck_cm: "목둘레",
  back_cm: "등길이",
  sleeve_cm: "소매길이",
  width_cm: "폭",
  milk: "우유",
  chicken: "닭고기",
  beef: "소고기",
  duck: "오리고기",
  salmon: "연어",
  grain: "곡물",
  raw_ingredients: "원재료 정보",
  raw_materials: "소재·원단 정보",
  careMethod: "세탁·관리 방법",
  measure_basis: "측정 기준",
};

const INLINE_TERM_REPLACEMENTS: [RegExp, string][] = [
  [/등록 원재료표\(raw_ingredients\) 및 ProductIngredient 검증/g, "등록 원재료표"],
  [/AI 추출 치수 검수/g, "상세 치수 확인 요청"],
  [/\(\s*belly_cm\s*\)/g, "(배 길이)"],
  [/\(\s*chest_cm\s*\)/g, "(가슴둘레)"],
  [/\(\s*neck_cm\s*\)/g, "(목둘레)"],
  [/\(\s*back_cm\s*\)/g, "(등길이)"],
  [/\(\s*sleeve_cm\s*\)/g, "(소매길이)"],
  [/\(\s*width_cm\s*\)/g, "(폭)"],
  [/\(\s*milk\s*\)/g, "(우유)"],
  [/\(\s*chicken\s*\)/g, "(닭고기)"],
  [/\(\s*beef\s*\)/g, "(소고기)"],
  [/\(\s*duck\s*\)/g, "(오리고기)"],
  [/\(\s*salmon\s*\)/g, "(연어)"],
  [/\(\s*grain\s*\)/g, "(곡물)"],
  [/\(\s*careMethod\s*\)/g, "(세탁·관리 방법)"],
  [/\(\s*raw_ingredients\s*\)/g, "(원재료 정보)"],
  [/\(\s*raw_materials\s*\)/g, "(소재·원단 정보)"],
  [/\bProductIngredient\b/g, "원재료 성분표"],
  [/\bbelly_cm\b/g, "배 길이"],
  [/\bchest_cm\b/g, "가슴둘레"],
  [/\bneck_cm\b/g, "목둘레"],
  [/\bback_cm\b/g, "등길이"],
  [/\bsleeve_cm\b/g, "소매길이"],
  [/\bwidth_cm\b/g, "폭"],
  [/\bcareMethod\b/g, "세탁·관리 방법"],
  [/\braw_ingredients\b/g, "원재료 정보"],
];

export function formatFieldLabel(key: string | null | undefined): string {
  if (!key) return "확인 필요 항목";
  return FIELD_LABEL_MAP[key] ?? humanizeSellerText(key);
}

export function humanizeSellerText(text: string): string {
  let result = text;
  for (const [pattern, replacement] of INLINE_TERM_REPLACEMENTS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

export function formatSpecValue(
  value: string | null | undefined,
  targetField?: string | null,
): string {
  if (value === null || value === undefined || value === "") return "미입력";
  const trimmed = value.trim();
  const isCmField = Boolean(targetField && targetField.endsWith("_cm"));
  if (isCmField && /^\d+(?:\.\d+)?$/.test(trimmed)) {
    return `${trimmed}cm`;
  }
  return trimmed;
}

export function formatKoreanDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatKoreanDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function isFoodProductName(productName: string): boolean {
  return /(사료|간식|트릿|져키|껌|동결건조|캔|파우치|영양제|유산균)/.test(productName);
}
