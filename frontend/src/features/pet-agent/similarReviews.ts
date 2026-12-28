import type { DogProfile } from "@/entities/pet/types";
import { closeFitText, countRows, stageText } from "@/entities/review/reviewSummary";
import type { ProductReviewsState } from "@/entities/review/useProductReviews";
import { withParticle } from "@/lib/particle";

export type SimilarReviews = {
  title: string;
  role?: "status" | "alert";
  /** 답별 마리 수 */
  rows: { label: string; count: number }[];
  /** 가슴둘레가 가까운 아이들이 산 사이즈 */
  closeFit: string | null;
  hasExample: boolean;
};

/** 비슷한 아이는 서버가 고르고 센다. 여기서는 상세 창에 쓸 글로 바꾸기만 한다. */
export function similarReviews(dog: Pick<DogProfile, "name" | "weightKg">, state: ProductReviewsState): SimilarReviews {
  const notice = (title: string, role?: SimilarReviews["role"]): SimilarReviews => ({ title, role, rows: [], closeFit: null, hasExample: false });
  if (state.status !== "ready") {
    return state.status === "loading"
      ? notice("후기를 불러오는 중이에요.", "status")
      : notice("후기를 불러오지 못했어요. 창을 닫고 다시 열어 주세요.", "alert");
  }
  if (state.totalCount === 0) return notice("아직 등록된 후기가 없어요.");
  const { summary } = state;
  if (!summary) return notice("후기 요약을 불러오지 못했어요. 창을 닫고 다시 열어 주세요.", "alert");

  const withDog = withParticle(dog.name, "과", "와");
  const shared = {
    closeFit: summary.closeFit && closeFitText(dog.name, summary.closeFit),
    hasExample: state.reviews.some(({ source }) => source === "example"),
  };
  if (!summary.stage) {
    const title = dog.weightKg === null
      ? "프로필에 몸무게를 넣으면 비슷한 아이의 후기를 모아 드려요."
      : `${withDog} 비슷한 아이의 후기가 아직 3마리가 안 돼요.`;
    return { title, rows: [], ...shared };
  }
  const rows = countRows(summary.counts) ?? [];
  const title = `${withDog} ${stageText(summary.stage)} ${summary.sampleCount}마리`;
  return { title: rows.length > 0 ? `${title}의 답` : `${title}가 후기를 썼지만, 고른 답은 아직 없어요.`, rows, ...shared };
}
