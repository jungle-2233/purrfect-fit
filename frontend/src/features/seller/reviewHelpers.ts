import type { SellerReviewItem } from "./types";

function isFoodProductName(productName: string): boolean {
  return /(사료|간식|트릿|져키|껌|동결건조|캔|파우치|영양제|유산균)/.test(productName);
}

const SIZE_TAG_LABELS: Record<string, string> = {
  small: "작아요",
  tight: "타이트함",
  fit: "딱 맞아요",
  large: "커요",
  loose: "넉넉함",
};

const FIT_ISSUE_VALUES = new Set(["small", "tight", "large", "loose"]);

const ANSWER_LABEL_MAP: Record<string, Record<string, string>> = {
  size: SIZE_TAG_LABELS,
  palatability: {
    high: "기호성 높음",
    medium: "기호성 보통",
    low: "기호성 낮음",
  },
  stretch: {
    none: "신축성 없음",
    low: "신축성 적음",
    medium: "신축성 보통",
    good: "신축성 좋음",
    high: "신축성 좋음",
  },
  digestion: {
    good: "소화 편안함",
    normal: "소화 보통",
    bad: "소화 불편",
  },
};

export function formatReviewAnswerTag(key: string, value: string): string {
  const mapped = ANSWER_LABEL_MAP[key]?.[value];
  if (mapped) return mapped;
  if (SIZE_TAG_LABELS[value]) return SIZE_TAG_LABELS[value];
  return `${key}: ${value}`;
}

export function deriveReviewTags(answers: Record<string, string> | null): string[] {
  if (!answers) return [];
  return Object.entries(answers)
    .filter(([, value]) => Boolean(value))
    .map(([key, value]) => formatReviewAnswerTag(key, value));
}

export function hasReviewFitIssue(answers: Record<string, string> | null): boolean {
  const sizeAnswer = answers?.size;
  return Boolean(sizeAnswer && FIT_ISSUE_VALUES.has(sizeAnswer));
}

export function formatReviewSource(source: string): string {
  if (source === "internal" || source === "platform") return "자사몰 구매 후기";
  if (source === "external") return "외부 연동 후기";
  if (source === "collected") return "외부 채널 후기";
  if (source === "form") return "직접 작성 후기";
  return source;
}

export function formatPetProfile(review: SellerReviewItem): string[] {
  const parts: string[] = [];
  const isFood = isFoodProductName(review.productName ?? "");
  if (review.breed) parts.push(review.breed);
  if (review.weightKg !== null) parts.push(`${review.weightKg}kg`);
  if (!isFood && review.chestCm !== null) parts.push(`가슴둘레 ${review.chestCm}cm`);
  if (review.sizeLabel) parts.push(`구매 사이즈: ${review.sizeLabel}`);
  return parts;
}
