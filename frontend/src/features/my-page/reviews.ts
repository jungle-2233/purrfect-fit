import type { MyReview, Purchase, ReviewState, SavedReview } from "./types";

/** 답 코드와 화면 문구. backend/app/codes/seed.py의 REVIEW_* 분류와 똑같이 맞춘다. 화면에는 적힌 순서대로 보인다. */
export const CHOICES: Record<string, { code: string; label: string }[]> = {
  size: [
    { code: "small", label: "작았어요" },
    { code: "just_right", label: "딱 맞았어요" },
    { code: "large", label: "컸어요" },
  ],
  appetite: [
    { code: "well", label: "잘 먹었어요" },
    { code: "some", label: "조금 먹었어요" },
    { code: "none", label: "안 먹었어요" },
  ],
  satisfaction: [
    { code: "good", label: "마음에 들어요" },
    { code: "ok", label: "보통이에요" },
    { code: "bad", label: "아쉬워요" },
  ],
  after_eating: [
    { code: "fine", label: "괜찮았어요" },
    { code: "upset", label: "탈이 났어요" },
    { code: "unsure", label: "잘 모르겠어요" },
  ],
  comfort: [
    { code: "comfortable", label: "편해했어요" },
    { code: "awkward", label: "조금 어색해했어요" },
    { code: "disliked", label: "싫어했어요" },
  ],
};

/** 저장된 답을 화면 문구로 바꾼다. 모르는 속성이나 코드는 뺀다. */
export function answerLabels(answers: Record<string, string>): string[] {
  return Object.entries(CHOICES).flatMap(([name, choices]) => choices.find(({ code }) => code === answers[name])?.label ?? []);
}

/** 후기에 그 구매의 상품 이름과 옵션을 붙인다. */
export function toMyReviews(saved: SavedReview[], purchases: Purchase[]): MyReview[] {
  return saved.map(({ orderItemId, answers, ...review }) => {
    const purchase = purchases.find(({ id }) => id === orderItemId);
    return { ...review, name: purchase?.name ?? "", option: purchase?.option ?? "", answers: answerLabels(answers) };
  });
}

/** 산 상품 중 아직 후기를 쓰지 않은 것 */
export function withoutReview(purchases: Purchase[]): Purchase[] {
  return purchases.filter(({ reviewId }) => reviewId === null);
}

/**
 * 지금 보여 줄 상태를 고른다. loaded는 마지막으로 읽은 결과와 그때 로그인해 있던 사람이다.
 * 로그아웃 요청이 끝나기 전에는 쿠키가 남아 있어, 로그인한 사람이 없으면 읽은 결과를 절대 쓰지 않는다.
 */
export function visibleState(
  userId: string | null,
  isLoggedOut: boolean,
  loaded: { userId: string; state: ReviewState } | null,
): ReviewState {
  // userId가 없는데 로그아웃도 아니면 로그인 확인이 아직 끝나지 않은 것이다.
  if (userId === null) return { status: isLoggedOut ? "login" : "loading" };
  // 계정이 바뀐 직후 앞 사람의 후기가 보이지 않게 한다.
  return loaded?.userId === userId ? loaded.state : { status: "loading" };
}
