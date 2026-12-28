import { categories } from "@/entities/product/shopProducts";
import { EXAMPLE_INGREDIENTS } from "./exampleIngredients";
import { exampleReviews } from "./exampleReviews";
import { judge } from "./ingredients";
import type { MemberDog, PetReview, Product, Verdict } from "./types";

// shortcut: 백엔드가 없어 비슷한 아이 고르기와 추천 순서를 임시로 프론트에서 정한다.
// 추천·후기 API가 생기면 이 파일의 계산을 백엔드로 옮기고, 화면은 API가 준 결과만 보여 주도록 수정해야 한다.

export const SIMILAR_KG = 1;
const ENOUGH = 2 / 3;

export const isEdible = (item: Product) => item.category === categories.food || item.category === categories.snack;

export function resultLabels(item: Product): Record<PetReview["result"], string> {
  if (isEdible(item)) return { good: "잘 먹음", ok: "보통", bad: "안 먹음" };
  if (item.option === "사이즈") return { good: "잘 맞음", ok: "보통", bad: "안 맞음" };
  return { good: "만족", ok: "보통", bad: "아쉬움" };
}

/** 몸무게 차이가 1kg 이하인 아이의 후기. 몸무게를 모르면 고르지 않는다. */
export function similarReviews<T extends { weightKg: number | null }>(reviews: T[], weightKg: number | null): T[] {
  if (weightKg === null) return [];
  // 5.2 - 4.2가 1.0000000000000002가 되지 않게 0.1kg 단위로 비교한다. 몸무게가 없는 후기는 뺀다.
  return reviews.filter((review) => review.weightKg !== null && Math.round(Math.abs(review.weightKg - weightKg) * 10) <= SIMILAR_KG * 10);
}

export type PetFit = {
  tone: "good" | "check" | "bad";
  badge: string;
  recommended: boolean;
  similar: PetReview[];
  goodCount: number;
  verdict: Verdict | null;
};

function allergyBadge(verdict: Verdict, allergies: string[]): Pick<PetFit, "tone" | "badge"> {
  switch (verdict.status) {
    case "safe": return { tone: "good", badge: `${allergies.join("·")} 없음` };
    case "has": return { tone: "bad", badge: `${verdict.allergies.join("·")} 포함` };
    case "check": return { tone: "check", badge: "원료 미확인" };
    case "unknownDog": return { tone: "check", badge: "알레르기 모름" };
    case "noAllergy": return { tone: "good", badge: "알레르기 없음" };
  }
}

export function petFit(item: Product, dog: MemberDog): PetFit {
  const similar = similarReviews(exampleReviews(item.productId), dog.weightKg);
  const goodCount = similar.filter((review) => review.result === "good").length;
  const liked = similar.length > 0 && goodCount / similar.length >= ENOUGH;
  const verdict = isEdible(item) ? judge(EXAMPLE_INGREDIENTS[item.productId] ?? null, dog).verdict : null;
  const result: Pick<PetFit, "tone" | "badge"> = verdict
    ? allergyBadge(verdict, dog.allergies)
    : similar.length === 0
      ? { tone: "check", badge: "비슷한 아이 후기 없음" }
      : liked
        ? { tone: "good", badge: "비슷한 아이가 만족" }
        : { tone: "check", badge: "의견이 갈려요" };
  return { ...result, recommended: result.tone === "good" && liked, similar, goodCount, verdict };
}

const ORDER = { good: 0, check: 1, bad: 2 };
const goodRate = ({ similar, goodCount }: PetFit) => (similar.length ? goodCount / similar.length : 0);

/** 추천, 확인 필요, 알레르기 포함 순서. 같은 칸에서는 비슷한 아이의 만족 비율이 높은 것부터 */
export function rankForPet(items: Product[], dog: MemberDog) {
  return items
    .map((item) => ({ item, fit: petFit(item, dog) }))
    .sort((a, b) =>
      Number(b.fit.recommended) - Number(a.fit.recommended)
      || ORDER[a.fit.tone] - ORDER[b.fit.tone]
      || goodRate(b.fit) - goodRate(a.fit));
}

/** "20g", "1.3kg", "15g×4p"를 읽는다. 무게를 모르면 null */
export function pricePer100g(item: Product): number | null {
  const [, amount, unit, count] = item.selected.match(/^([\d.]+)(kg|g)(?:×(\d+)p)?$/) ?? [];
  if (!amount || item.unitPrice === null) return null;
  const grams = Number(amount) * (unit === "kg" ? 1000 : 1) * Number(count ?? 1);
  return Math.round((item.unitPrice / grams) * 100);
}
