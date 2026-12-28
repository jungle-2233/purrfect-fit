import { tagLabels } from "@/entities/product/tags";
import { products } from "./catalog";
import { withParticle } from "./particle";
import { isEdible, type PetFit, rankForPet, resultLabels } from "./petFit";
import { mainIngredients } from "./productInfo";
import type { MemberDog, Product } from "./types";

export type Alternative = { item: Product; fit: PetFit | null };

export const sharedIngredients = (a: Product, b: Product) =>
  mainIngredients(a.productId).filter((name) => mainIngredients(b.productId).includes(name));

// shortcut: 백엔드가 없어 대체 상품을 임시로 프론트에서 고른다. 추천 API가 생기면 API가 준 결과로 바꾼다.
/** 같은 종류에서 지금 살 수 있는 상품 두 개. 아이를 알면 알레르기 원료가 든 상품은 빼고 excluded로 돌려준다. */
export function findAlternatives(item: Product, dog: MemberDog | null, limit = 2): { picked: Alternative[]; excluded: Product[] } {
  const candidates = products
    .filter((other) => other.category === item.category && other.productId !== item.productId && !other.soldOut && other.unitPrice !== null)
    .sort((a, b) => sharedIngredients(item, b).length - sharedIngredients(item, a).length);
  if (!dog) return { picked: candidates.slice(0, limit).map((other) => ({ item: other, fit: null })), excluded: [] };

  const ranked = rankForPet(candidates, dog);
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
  const unread = fit ? fit.verdict?.status === "check" : mainIngredients(item.productId).length === 0;
  if (unread) reasons.push({ good: false, text: "원료를 확인하지 못했어요" });
  else if (fit?.verdict?.status === "safe") reasons.push({ good: true, text: fit.badge });
  const shared = sharedIngredients(original, item);
  if (shared.length) reasons.push({ good: true, text: `먹던 것과 같은 ${shared.join(", ")}` });
  return reasons;
}

export const similarText = (item: Product, { similar, goodCount }: PetFit) =>
  `비슷한 아이 ${similar.length}마리 중 ${goodCount}마리 ${resultLabels(item).good}`;

/** 먼저 추천할 상품이 없는 이유 */
export function noPickReason({ fit }: Alternative, dog: MemberDog): string {
  if (fit?.verdict?.status === "unknownDog") return `${dog.name}의 알레르기를 아직 몰라요. 원료를 보고 골라 주세요.`;
  if (fit?.verdict?.status === "check") return "대체 상품의 원료를 확실히 확인하지 못했어요. 포장지의 원료를 보고 골라 주세요.";
  if (dog.weightKg === null) return `${dog.name}의 몸무게를 몰라 비슷한 아이의 후기를 찾지 못했어요.`;
  if (!fit?.similar.length) return `${withParticle(dog.name, "과", "와")} 비슷한 아이의 후기가 아직 없어요. 아래에서 보고 골라 주세요.`;
  return "비슷한 아이들의 의견이 갈려요. 아래에서 보고 골라 주세요.";
}
