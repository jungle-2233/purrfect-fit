import { tagLabels } from "@/entities/product/tags";
import type { ReviewSummary } from "@/entities/review/types";
import { withParticle } from "@/lib/particle";
import { evaluateFit, isEdible, type PetFit, rankForPet, resultLabels } from "./petFit";

import type { SnackVerdicts } from "@/entities/product/snackVerdict";
import type { MemberDog, Product as CatalogProduct } from "./types";

export type ComparisonProduct = CatalogProduct & { mainNames: string[] };
type Product = ComparisonProduct;
export type Summaries = Record<string, ReviewSummary["counts"] | null>;

export function comparisonFit(item: Product, dog: MemberDog, verdicts: SnackVerdicts, summaries: Summaries) {
  const [aspect, positive] = isEdible(item) ? ["appetite", "well"]
    : item.option === "사이즈" ? ["size", "just_right"] : ["satisfaction", "good"];
  const counts = summaries[item.productId]?.[aspect] ?? {};
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return evaluateFit(item, dog, verdicts, total, counts[positive] ?? 0);
}

export type Alternative = { item: Product; fit: PetFit | null };

export function ingredientPreview(names: string[]) {
  const visible = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${visible} 외 ${names.length - 3}개` : visible;
}

export const sharedIngredients = (a: Product, b: Product) =>
  a.mainNames.filter((name) => b.mainNames.includes(name));

/** 알레르기 판정이 필요한 상품. 원래 상품도 표에서 비교하므로 함께 넣는다. */
export const verdictIds = (item: Product, products: Product[]) =>
  isEdible(item) ? [item, ...products].filter((other) => other.category === item.category).map(({ productId }) => productId) : [];

/** 같은 종류에서 지금 살 수 있는 상품 두 개. 아이를 알면 알레르기 원료가 든 상품은 빼고 excluded로 돌려준다. */
export function findAlternatives(item: Product, dog: MemberDog | null, verdicts: SnackVerdicts, products: Product[], summaries: Summaries, limit = 2): { picked: Alternative[]; excluded: Product[] } {
  const candidates = products
    .filter((other) => other.category === item.category && other.productId !== item.productId && !other.soldOut && other.unitPrice !== null)
    .sort((a, b) => sharedIngredients(item, b).length - sharedIngredients(item, a).length);
  if (!dog) return { picked: candidates.slice(0, limit).map((other) => ({ item: other, fit: null })), excluded: [] };

  const ranked = rankForPet(candidates, dog, verdicts, candidate => comparisonFit(candidate, dog, verdicts, summaries));
  return {
    picked: ranked.filter(({ fit }) => fit.tone !== "bad").slice(0, limit),
    excluded: ranked.filter(({ fit }) => fit.tone === "bad").map((entry) => entry.item),
  };
}

export type Reason = { good: boolean; text: string };

/** 카드에 보일 짧은 이유. 원료를 확인하지 못한 것은 숨기지 않는다. */
export function cardReasons(original: Product, { item, fit }: Alternative): Reason[] {
  if (!isEdible(item)) return [{ good: true, text: tagLabels(item.tags).join(" · ") }];
  const reasons: Reason[] = [];
  if (fit) reasons.push({ good: fit.tone === "good", text: fit.badge });
  else if (item.mainNames.length === 0) reasons.push({ good: false, text: "원료를 확인하지 못했어요" });
  const shared = sharedIngredients(original, item);
  if (shared.length) reasons.push({ good: true, text: `먹던 것과 같은 ${shared.join(", ")}` });
  return reasons;
}

export const similarText = (item: Product, { similarCount, goodCount }: PetFit) =>
  `비슷한 아이 ${similarCount}마리 중 ${goodCount}마리 ${resultLabels(item).good}`;

/** 먼저 추천할 상품이 없는 이유 */
export function noPickReason({ fit }: Alternative, dog: MemberDog): string {
  const verdict = fit?.verdict;
  if (verdict === "failed") return "알레르기 판정을 불러오지 못했어요. 새로고침하거나 포장지의 원료를 보고 골라 주세요.";
  if (verdict?.reason === "pet_allergy_unknown") return `${dog.name}의 알레르기를 아직 몰라요. 원료를 보고 골라 주세요.`;
  if (verdict?.reason === "unlisted_allergy") return `아직 비교하지 못하는 알레르기(${dog.unlistedAllergies.join(", ")})가 있어요. 포장지의 원료를 보고 골라 주세요.`;
  if (verdict?.reason === "egg_with_chicken") return "대체 상품에 계란이 들어 있어요. 닭 알레르기가 있는 아이가 먹어도 되는지 확인해 주세요.";
  if (verdict?.reason) return "대체 상품의 원료를 확실히 확인하지 못했어요. 포장지의 원료를 보고 골라 주세요.";
  if (dog.weightKg === null) return `${dog.name}의 몸무게를 몰라 비슷한 아이의 후기를 찾지 못했어요.`;
  if (!fit?.similarCount) return `${withParticle(dog.name, "과", "와")} 비슷한 아이의 후기가 아직 없어요. 아래에서 보고 골라 주세요.`;
  return "비슷한 아이들의 의견이 갈려요. 아래에서 보고 골라 주세요.";
}
