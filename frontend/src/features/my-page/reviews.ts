import { answerLabels } from "@/entities/review/answers";
import type { MyReview, Purchase, SavedReview } from "./types";

/** 후기에 그 구매의 상품 이름과 옵션, 상품 사진을 붙인다. */
export function toMyReviews(saved: SavedReview[], purchases: Purchase[]): MyReview[] {
  return saved.map(({ orderItemId, answers, ...review }) => {
    const purchase = purchases.find(({ id }) => id === orderItemId);
    return {
      ...review,
      name: purchase?.name ?? "",
      option: purchase?.option ?? "",
      imageUrl: purchase?.imageUrl ?? "",
      answers: answerLabels(answers),
      answerCodes: answers,
      // 구매를 못 찾으면 저장된 답의 질문을 그대로 다시 묻는다.
      questions: purchase?.questions ?? Object.keys(answers),
    };
  });
}

/** 지금 후기를 쓸 수 있는 것. 배송이 끝났고 아직 쓰지 않은 상품이다. 서버도 같은 검사를 한다. */
export function withoutReview(purchases: Purchase[]): Purchase[] {
  return purchases.filter(({ reviewId, status }) => reviewId === null && status === "delivered");
}

/**
 * 지금 보여 줄 상태를 고른다. loaded는 마지막으로 읽은 결과와 그때 로그인해 있던 사람이다.
 * 로그아웃 요청이 끝나기 전에는 쿠키가 남아 있어, 로그인한 사람이 없으면 읽은 결과를 절대 쓰지 않는다.
 */
export function visibleState<S extends { status: string }>(
  userId: string | null,
  isLoggedOut: boolean,
  loaded: { userId: string; state: S } | null,
): S | { status: "loading" | "login" } {
  // userId가 없는데 로그아웃도 아니면 로그인 확인이 아직 끝나지 않은 것이다.
  if (userId === null) return { status: isLoggedOut ? "login" : "loading" };
  // 계정이 바뀐 직후 앞 사람의 기록이 보이지 않게 한다.
  return loaded?.userId === userId ? loaded.state : { status: "loading" };
}

/**
 * 고치기 창에 남은 사진과 저장된 사진을 견줘, 지울 사진의 번호와 새로 올릴 사진을 고른다.
 * photos에는 저장된 사진 주소와 새로 고른 사진(data URL)이 섞여 있다.
 */
export function photoChanges(
  saved: { imageUrls: string[]; imageIds: string[] },
  photos: string[],
): { removed: string[]; added: string[] } {
  return {
    removed: saved.imageIds.filter((_, index) => !photos.includes(saved.imageUrls[index])),
    added: photos.filter((photo) => !saved.imageUrls.includes(photo)),
  };
}
