import { CHOICES } from "@/entities/review/answers";
import { withParticle } from "@/lib/particle";
import type { CloseFit, ProductReview, ReviewSummary } from "./types";

/** 같은 아이가 쓴 후기는 한 마리로 센다. 아이를 모르는 후기는 후기 하나를 한 마리로 센다. */
export function countDogs(reviews: ProductReview[]): number {
  return new Set(reviews.map(({ petId, reviewId }) => petId ?? reviewId)).size;
}

/** 후기들이 답한 첫 질문(사이즈, 먹은 정도, 만족도 순)의 답별 마리 수. 답한 후기가 없으면 null이다. */
export function answerCounts(reviews: ProductReview[]): { label: string; count: number }[] | null {
  const name = Object.keys(CHOICES).find((key) => reviews.some(({ answers }) => answers?.[key]));
  if (!name) return null;
  return CHOICES[name].map(({ code, label }) => ({
    label,
    count: countDogs(reviews.filter(({ answers }) => answers?.[name] === code)),
  }));
}

/** 서버가 센 답별 마리 수 중 첫 질문(사이즈, 먹은 정도, 만족도 순)을 화면 문구로 바꾼다. 없으면 null이다. */
export function countRows(counts: ReviewSummary["counts"]): { label: string; count: number }[] | null {
  const name = Object.keys(CHOICES).find((key) => counts[key]);
  return name ? CHOICES[name].map(({ code, label }) => ({ label, count: counts[name][code] ?? 0 })) : null;
}

/** "먹은 뒤" 답별 마리 수. 비슷한 아이가 아니라 받은 후기 전체로 센다. 답한 후기가 없으면 null이다. */
export function afterEatingCounts(reviews: ProductReview[]): { label: string; count: number }[] | null {
  const answered = reviews.filter(({ answers }) => answers?.after_eating);
  if (!answered.length) return null;
  return CHOICES.after_eating.map(({ code, label }) => ({
    label,
    count: countDogs(answered.filter(({ answers }) => answers?.after_eating === code)),
  }));
}

const STAGES: Record<NonNullable<ReviewSummary["stage"]>, string> = {
  breed_weight_chest: "견종·몸무게·가슴둘레가",
  breed_weight: "견종·몸무게가",
  weight: "몸무게가",
};

/** 어디까지 좁혀 묶었는지. 예: "견종·몸무게가 비슷한" */
export function stageText(stage: NonNullable<ReviewSummary["stage"]>): string {
  return `${STAGES[stage]} 비슷한`;
}

/** 가슴둘레가 가까운 아이들이 산 사이즈를 한 줄로 말한다. 서버가 센 숫자만 쓴다. */
export function closeFitText(dogName: string, fit: CloseFit): string {
  const bought = `${withParticle(dogName, "과", "와")} 가슴둘레가 ${fit.withinCm}cm 이내인 아이 ${fit.dogCount}마리 중 ${fit.sizeDogCount}마리가 ${fit.sizeLabel} 사이즈를 샀어요.`;
  // 많이 샀어도 작거나 컸다는 답이 있으면 숨기지 않고 함께 말한다.
  const answers = [
    [fit.justRightDogCount, "딱 맞았어요"],
    [fit.smallDogCount, "작았어요"],
    [fit.largeDogCount, "컸어요"],
  ].filter(([count]) => count);
  if (!answers.length) return bought;
  if (answers.length === 1) return `${bought} 그중 ${answers[0][0]}마리가 "${answers[0][1]}"라고 답했어요.`;
  return `${bought} 그중 ${answers.map(([count, label]) => `${count}마리는 "${label}"`).join(", ")}라고 답했어요.`;
}

/** 고른 답과 다르게 쓴 말을 그대로 옮긴다. 어느 쪽이 맞는지 고르지 않는다. 모르는 답은 뺀다. */
export function conflictTexts(conflicts: ReviewSummary["conflicts"]): { reviewId: string; text: string }[] {
  return conflicts.flatMap(({ reviewId, aspect, answer, quote }) => {
    const label = CHOICES[aspect]?.find(({ code }) => code === answer)?.label;
    return label ? [{ reviewId, text: `"${label}"를 고른 후기에 "${quote}"라는 말도 있어요.` }] : [];
  });
}
