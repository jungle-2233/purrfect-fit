import type { SellerReviewItem } from "./reviewsTypes";

const NON_WEARABLE_CATEGORIES = new Set(["food", "snack", "health"]);

// backend/app/codes/seed.py 공통코드 기준 라벨 매핑
const SIZE_TAG_LABELS: Record<string, string> = {
  small: "작았어요",
  just_right: "딱 맞았어요",
  large: "컸어요",
};

const FIT_ISSUE_VALUES = new Set(["small", "large"]);

const ANSWER_LABEL_MAP: Record<string, Record<string, string>> = {
  size: SIZE_TAG_LABELS,
  comfort: {
    comfortable: "편해했어요",
    awkward: "조금 어색해했어요",
    disliked: "싫어했어요",
  },
  appetite: {
    well: "잘 먹었어요",
    some: "조금 먹었어요",
    none: "안 먹었어요",
  },
  after_eating: {
    fine: "괜찮았어요",
    upset: "탈이 났어요",
    unsure: "잘 모르겠어요",
  },
  afterEating: {
    fine: "괜찮았어요",
    upset: "탈이 났어요",
    unsure: "잘 모르겠어요",
  },
  // 판매자 화면은 질문 없이 답만 보여 줘서, 사이즈 답과 헷갈리지 않게 무엇의 크기인지 적는다.
  kibble_size: {
    small: "알갱이가 작았어요",
    just_right: "알갱이 크기가 적당했어요",
    large: "알갱이가 컸어요",
  },
  satisfaction: {
    good: "마음에 들어요",
    ok: "보통이에요",
    bad: "아쉬워요",
  },
  shrink: {
    yes: "세탁 후 줄었어요",
    no: "세탁해도 줄지 않았어요",
  },
  static: {
    yes: "정전기가 나요",
    no: "정전기가 없어요",
  },
  put_on: {
    easy: "입히기 쉬워요",
    hard: "입히기 어려워요",
  },
  putOn: {
    easy: "입히기 쉬워요",
    hard: "입히기 어려워요",
  },
};

const SOURCE_LABELS: Record<string, string> = {
  form: "직접 작성 후기",
  agent: "AI 대화 후기",
  collected: "외부 수집 후기",
  example: "예시 데이터",
};

export function formatReviewAnswerTag(key: string, value: string): string {
  const mapped = ANSWER_LABEL_MAP[key]?.[value];
  if (mapped) return mapped;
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
  return SOURCE_LABELS[source] ?? source;
}

export function formatPetProfile(
  review: Pick<
    SellerReviewItem,
    "productCategory" | "weightKg" | "chestCm" | "sizeLabel"
  >,
  breedLabel: string | null = null,
): string[] {
  const parts: string[] = [];
  const hideChest = NON_WEARABLE_CATEGORIES.has(review.productCategory);

  if (breedLabel) parts.push(breedLabel);
  if (review.weightKg !== null) parts.push(`${review.weightKg}kg`);
  if (!hideChest && review.chestCm !== null) parts.push(`가슴둘레 ${review.chestCm}cm`);
  if (review.sizeLabel) parts.push(`구매 사이즈: ${review.sizeLabel}`);
  return parts;
}

export function formatReviewDateTime(iso: string | null | undefined): string {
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
