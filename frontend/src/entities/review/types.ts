/** 서버에 저장된 상품 후기 하나. 견종·몸무게·사이즈는 후기를 쓸 때의 값이다. */
export type ProductReview = {
  reviewId: string;
  petId: string | null;
  source: string; // example이면 화면에 "예시 데이터"로 표시한다
  createdAt: string;
  rating: number | null;
  content: string | null;
  answers: Record<string, string> | null; // 속성 이름과 답 코드. 예: { size: "just_right" }
  breed: string | null; // 공통코드 BREED
  weightKg: number | null;
  sizeLabel: string | null;
  imageUrls: string[];
};

export type ProductReviews = { totalCount: number; ratingAverage: number | null; reviews: ProductReview[] };

/** 가슴둘레가 withinCm 이내인 아이들이 가장 많이 산 사이즈 */
export type CloseFit = {
  withinCm: number;
  dogCount: number;
  sizeLabel: string;
  sizeDogCount: number; // 그 사이즈를 산 아이 수
  justRightDogCount: number; // 그중 "딱 맞았어요"라고 답한 아이 수
  smallDogCount: number; // 그중 "작았어요"라고 답한 아이 수
  largeDogCount: number; // 그중 "컸어요"라고 답한 아이 수
};

/** 요약 문장 하나와 그 말이 나온 후기 */
export type SummarySentence = { text: string; reviewIds: string[] };

/** 비슷한 아이 요약 API의 응답. stage는 어디까지 좁혀 묶었는지이고, 3마리가 안 모였으면 null이다. */
export type ReviewSummary = {
  stage: "breed_weight_chest" | "breed_weight" | "weight" | null;
  sampleCount: number;
  sourceReviewIds: string[];
  // AI가 쓴 요약 글. 아직 만들지 않았거나 만들 수 없으면 null이다
  pros: SummarySentence[] | null;
  cons: SummarySentence[] | null;
  sizeOpinion: string | null;
  counts: Record<string, Record<string, number>>; // 질문마다 답별 마리 수. 예: { size: { just_right: 4 } }
  /** 고른 답(answer)과 글에서 뽑은 값이 다른 후기. quote는 후기 글 그대로다. */
  conflicts: { reviewId: string; aspect: string; answer: string; value: string; quote: string }[];
  closeFit: CloseFit | null;
};
