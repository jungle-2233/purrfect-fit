import { categories } from "@/entities/product/shopProducts";
import { exampleReviews } from "./exampleReviews";
import type { ProductSnackVerdict, SnackReason, SnackVerdicts } from "@/entities/product/snackVerdict";
import type { MemberDog, PetReview, Product } from "./types";

// shortcut: 백엔드가 없어 비슷한 아이 고르기와 추천 순서를 임시로 프론트에서 정한다. 알레르기는 판정 API의 결과를 쓴다.
// 추천·후기 API가 생기면 이 파일의 계산을 백엔드로 옮기고, 화면은 API가 준 결과만 보여 주도록 수정해야 한다.

export const SIMILAR_KG = 1;
const ENOUGH = 2 / 3;

// 판정 API가 받는 카테고리(food, snack, health)의 이름
const EDIBLE: string[] = [categories.food, categories.snack, "영양제·건강"];
export const isEdible = (item: Pick<Product, "category">) => EDIBLE.includes(item.category);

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

/** 비슷한 아이의 후기와 그중 만족한 아이 수 */
export function similarSummary(productId: string, dog: MemberDog) {
  const similar = similarReviews(exampleReviews(productId), dog.weightKg);
  return { similar, goodCount: similar.filter((review) => review.result === "good").length };
}

export type PetFit = {
  tone: "good" | "check" | "bad";
  badge: string;
  recommended: boolean;
  similarCount: number;
  goodCount: number;
  verdict: ProductSnackVerdict | "failed" | null;
};

const UNKNOWN_BADGES: Record<SnackReason, string> = {
  pet_allergy_unknown: "알레르기 모름",
  no_ingredients: "원료 확인 필요",
  unlisted_allergy: "알레르기 확인 필요",
  unread_ingredient: "원료 확인 필요",
  egg_with_chicken: "계란 확인 필요",
};

function allergyBadge(verdict: ProductSnackVerdict | "failed", dog: MemberDog): Pick<PetFit, "tone" | "badge"> {
  if (verdict === "failed") return { tone: "check", badge: "판정을 불러오지 못함" };
  if (verdict.reason) return { tone: "check", badge: UNKNOWN_BADGES[verdict.reason] };
  if (verdict.verdict === "has") return { tone: "bad", badge: `${verdict.allergens.join("·")} 포함` };
  return { tone: "good", badge: dog.allergyStatus === "none" ? "알레르기 없음" : `${dog.allergies.join("·")} 없음` };
}

/** verdicts는 간식 판정 API의 결과다. 먹는 상품인데 결과가 없으면 못 불러온 것으로 보고 추천하지 않는다. */
export function petFit(item: Product, dog: MemberDog, verdicts: SnackVerdicts) {
  const { similar, goodCount } = similarSummary(item.productId, dog);
  return { ...evaluateFit(item, dog, verdicts, similar.length, goodCount), similar };
}

export function evaluateFit(item: Product, dog: MemberDog, verdicts: SnackVerdicts, similarCount: number, goodCount: number): PetFit {
  const liked = similarCount > 0 && goodCount / similarCount >= ENOUGH;
  const verdict = isEdible(item) ? verdicts[item.productId] ?? "failed" : null;
  const result: Pick<PetFit, "tone" | "badge"> = verdict
    ? allergyBadge(verdict, dog)
    : similarCount === 0
      ? { tone: "check", badge: "비슷한 아이 후기 없음" }
      : liked
        ? { tone: "good", badge: "비슷한 아이가 만족" }
        : { tone: "check", badge: "의견이 갈려요" };
  return { ...result, recommended: result.tone === "good" && liked, similarCount, goodCount, verdict };
}

const ORDER = { good: 0, check: 1, bad: 2 };
const goodRate = ({ similarCount, goodCount }: PetFit) => (similarCount ? goodCount / similarCount : 0);

/** 추천, 확인 필요, 알레르기 포함 순서. 같은 칸에서는 비슷한 아이의 만족 비율이 높은 것부터 */
export function rankForPet<T extends Product>(items: T[], dog: MemberDog, verdicts: SnackVerdicts,
  evaluate: (item: T, dog: MemberDog, verdicts: SnackVerdicts) => PetFit = petFit) {
  return items
    .map((item) => ({ item, fit: evaluate(item, dog, verdicts) }))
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
