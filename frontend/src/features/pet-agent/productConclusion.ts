import type { MemberDog } from "@/entities/pet/memberDog";
import type { PurchaseProduct } from "@/entities/product/api";
import { hasExampleIngredients } from "@/entities/product/exampleIngredients";
import { sizeEstimateText } from "@/entities/product/sizeEstimateText";
import { bodyRangeReason, misfits, sizeVerdictText } from "@/entities/product/sizeVerdictText";
import type { ProductSizeVerdict, SizeVerdict } from "@/entities/product/sizeVerdict";
import type { ProductSnackVerdict } from "@/entities/product/snackVerdict";
import { verdictText } from "@/entities/product/snackVerdictText";
import { normalizeTagName } from "@/entities/product/tags";
import { stageText } from "@/entities/review/reviewSummary";
import type { SummarySentence } from "@/entities/review/types";
import type { ProductReviewsState } from "@/entities/review/useProductReviews";
import { withParticle } from "@/lib/particle";
import type { ShoppingTurnResponse } from "./types";

/** 결론을 뒷받침하는 한 줄. warn이면 체크 대신 주의 표시를 붙인다. */
export type Point = { tone: "good" | "warn"; text: string; sub?: string };
/** 상품 창의 결론. 판정은 서버가 하고, 여기서는 글로 바꾸기만 한다. */
export type Conclusion = { title: [string, string]; points: Point[]; note?: string; link?: { href: string; text: string } };
export type ConversationFitting = {
  verdict?: ProductSizeVerdict;
  chestCm?: number | null;
  previousChest?: boolean;
  measurements?: ShoppingTurnResponse["measurements"];
};

const SIZE_TITLES: Record<SizeVerdict["verdict"], string> = {
  fit: "딱 맞아요",
  ambiguous: "맞는지 애매해요",
  unfit: "안 맞아요",
  unknown: "맞는지 아직 몰라요",
};

/** 결론을 말할 사이즈. 고르지 않았으면 추천 사이즈, 추천이 없으면 가장 가까운 사이즈다. */
export function sizeInUse(verdict: ProductSizeVerdict, sizeId: string | null): SizeVerdict | undefined {
  const find = (id: string | null) => verdict.sizes.find((size) => size.sizeId === id);
  return find(sizeId) ?? find(verdict.recommendedSizeId) ?? (verdict.verdict === "unknown" ? undefined : find(verdict.closestSizeId));
}

/** 창이 열릴 때 골라 둘 사이즈. 추천이 없고 애매하면 결론에서 이유와 함께 말하는 가장 가까운 사이즈를, 안 맞으면 고르지 않는다. */
export function defaultSizeId(verdict: ProductSizeVerdict): string | null {
  return verdict.recommendedSizeId ?? (verdict.verdict === "ambiguous" ? verdict.closestSizeId : null);
}

export function conversationSizeConclusion(
  { verdict, chestCm, previousChest, measurements }: ConversationFitting, item: PurchaseProduct, dog: MemberDog, sizeId: string | null,
): Conclusion {
  if (!verdict || (sizeId && !verdict.sizes.some(size => size.sizeId === sizeId))) {
    return { title: [item.name, "사이즈 확인 필요"], points: [{ tone: "warn", text: "이 대화에서 확인한 사이즈 판정이 없어요." }] };
  }
  const fitDog = { ...dog, ...measurements, ...(previousChest ? { chestCm: chestCm ?? null } : {}) };
  const conclusion = sizeConclusion(verdict, item, fitDog, sizeId);
  if (!previousChest) return conclusion;

  return {
    title: [item.name, "이전 치수로 임시 판정"],
    points: [{ tone: "warn", text: `이전 가슴둘레${chestCm == null ? "" : ` ${chestCm}cm`} 기준이에요. 새 실측이 필요해요.` },
      ...conclusion.points
        .filter(point => point.tone === "warn" || point === conclusion.points[0])
        .map(point => ({ ...point, tone: "warn" as const }))],
  };
}

export function sizeConclusion(verdict: ProductSizeVerdict, item: PurchaseProduct, dog: MemberDog, sizeId: string | null): Conclusion {
  const size = sizeInUse(verdict, sizeId);
  const status = size?.verdict ?? verdict.verdict;
  const text = sizeVerdictText(verdict, item, dog);
  const link = { href: "/dog-profile", text: text.missing.length > 0 ? "아이 치수 넣기" : "아이 치수 고치기" };
  const title: Conclusion["title"] = [`${dog.name}한테`, !size && text.badge === "확인" ? "맞는 사이즈가 여러 개예요" : SIZE_TITLES[status]];

  const estimate = status === "unknown" ? sizeEstimateText(verdict) : null;
  if (estimate) return { title: [`${dog.name}의`, estimate.size], points: [{ tone: "warn", text: estimate.reason, sub: estimate.hint }], link };
  const body = item.sizeMeasureType === "body";
  if (!size || status === "unknown") {
    const reason = !size || verdict.verdict === "unknown" ? text.lines[0] : `${size.sizeLabel} 사이즈는 비교하지 못한 치수가 있어요.`;
    return { title, points: [{ tone: "warn", text: reason }], link };
  }
  const points: Point[] = [];
  if (status === "fit") {
    const slacks = ([["가슴", size.chest], ["등", size.back]] as const)
      .flatMap(([label, { slackCm }]) => (slackCm ? [`${label} ${slackCm}cm`] : []));
    points.push(body ? { tone: "good", text: bodyRangeReason(size) } : slacks.length > 0
      ? { tone: "good", text: `${slacks.join(", ")} 여유가 있어요`, sub: "숨쉬기 편하고 헐렁하지 않은 여유예요" }
      : { tone: "good", text: "치수가 꼭 맞아요" });
    if (size.sizeId === verdict.recommendedSizeId) points.push({ tone: "good", text: `${dog.name} 치수로 추천한 ${size.sizeLabel} 사이즈예요` });
    const options = item.options.filter((option) => option.sizeId === size.sizeId);
    if (item.soldOut || options.every(({ stock }) => stock <= 0)) {
      points.push({ tone: "warn", text: `${size.sizeLabel} 사이즈는 지금 살 수 없어요` });
    }
  } else {
    points.push({ tone: "warn", text: body ? bodyRangeReason(size) : misfits(size).join(", "), sub: `${size.sizeId === sizeId ? "" : "그나마 가까운 "}${size.sizeLabel} 사이즈 기준` });
  }
  // 신축성은 가슴 기준에만 쓴다.
  const note = item.isStretchy === null && size.chest.slackCm !== null ? "신축성이 충분한지 확인하기 어려워, 늘어나지 않는 옷을 기준으로 판정했어요." : undefined;
  return { title, points, note, link };
}

/** 원료를 쉼표로 나눈다. 괄호 안의 쉼표는 그대로 둔다. */
const splitIngredients = (raw: string) => raw.split(/,(?![^(]*\))/).map((one) => one.trim()).filter(Boolean);

/** 가장 많이 든 원료. 비율이 적혀 있지 않으면 null */
function mainIngredient(raw: string | null): Point | null {
  const [first, ...rest] = splitIngredients(raw ?? "");
  const main = first?.match(/^(.+?)\s*(\d+(?:\.\d+)?)\s*%$/);
  if (!main) return null;
  const others = rest.map((one) => one.replace(/\s*\d+(?:\.\d+)?\s*%/, ""));
  return { tone: "good", text: `${withParticle(main[1], "이", "가")} ${main[2]}%예요`, sub: others.length > 0 ? `나머지는 ${others.join(", ")}` : undefined };
}

export function snackConclusion(verdict: ProductSnackVerdict, item: PurchaseProduct, dog: MemberDog): Conclusion {
  const text = verdictText(verdict, dog);
  const subject = withParticle(dog.name, "이", "가");
  const example = hasExampleIngredients(item.productId) ? "이 상품의 원료는 화면 확인용 예시예요. " : "";
  const shared = {
    note: `${example}먹이기 전에 포장지의 원료를 한 번 더 확인해 주세요.`,
    link: { href: "/dog-profile", text: verdict.reason === "pet_allergy_unknown" ? "알레르기 넣기" : "알레르기 고치기" },
  };
  if (verdict.verdict === "has") {
    const names = verdict.ingredients.filter((row) => row.verdict === "has").map(({ rawName }) => rawName);
    const point: Point = { tone: "warn", text: `${withParticle(verdict.allergens.join(", "), "이", "가")} 들어 있어요`, sub: `상품에 적힌 원료 · ${names.join(", ")}` };
    return { title: [subject, "먹으면 안 돼요"], points: [point], ...shared };
  }
  if (verdict.verdict === "unknown") {
    return { title: [subject, "먹어도 되는지 몰라요"], points: [{ tone: "warn", text: text.title, sub: text.body }], ...shared };
  }
  const safe: Point = dog.allergyStatus === "none"
    ? { tone: "good", text: "피해야 할 원료가 없어요", sub: "프로필에 알레르기가 ‘없어요’로 되어 있어요" }
    : { tone: "good", text: `${withParticle(dog.allergies.join(", "), "이", "가")} 없어요`, sub: `${dog.name} 알레르기와 원료 ${verdict.ingredients.length}가지를 맞춰 봤어요` };
  const main = mainIngredient(item.rawIngredients);
  return { title: [subject, "먹어도 돼요"], points: main ? [safe, main] : [safe], ...shared };
}

const GOOD_ANSWERS = { appetite: ["well", "잘 먹었어요"], satisfaction: ["good", "마음에 들어 했어요"] } as const;
const ENOUGH = 3; // 이보다 적으면 후기 줄을 보여 주지 않는다

/** 비슷한 아이 후기 한 줄. 후기가 모자라면 null이다. 서버가 센 숫자만 쓴다. */
export function reviewPoint(state: ProductReviewsState, isSized: boolean): Point | null {
  if (state.status !== "ready" || !state.summary) return null;
  const { closeFit, counts, stage } = state.summary;
  const example = state.reviews.some(({ source }) => source === "example") ? " · 예시 후기" : "";
  // 사이즈표가 없는 옷은 closeFit이 없어 아래의 만족도로 말한다.
  if (isSized && closeFit) {
    if (closeFit.dogCount < ENOUGH) return null;
    // 많이 샀어도 작거나 컸다는 답이 있으면 숨기지 않고 함께 말한다.
    const misfit = [[closeFit.smallDogCount, "작았어요"], [closeFit.largeDogCount, "컸어요"]] as const;
    const answers = misfit.flatMap(([count, label]) => (count > 0 ? [` · ${label} ${count}마리`] : [])).join("");
    return {
      tone: closeFit.smallDogCount + closeFit.largeDogCount > closeFit.justRightDogCount ? "warn" : "good",
      text: `비슷한 아이 ${closeFit.dogCount}마리 중 ${closeFit.sizeDogCount}마리가 ${closeFit.sizeLabel} 사이즈를 입어요`,
      sub: `가슴둘레 차이가 ${closeFit.withinCm}cm 이내인 아이 기준${answers}${example}`,
    };
  }
  const name = counts.appetite ? "appetite" : "satisfaction";
  const total = Object.values(counts[name] ?? {}).reduce((sum, count) => sum + count, 0);
  if (!stage || total < ENOUGH) return null;
  const [code, label] = GOOD_ANSWERS[name];
  const good = counts[name][code] ?? 0;
  return {
    tone: good * 2 >= total ? "good" : "warn",
    text: `비슷한 아이 ${total}마리 중 ${good}마리가 ${label}`,
    sub: `${stageText(stage)} 아이 기준${example}`,
  };
}

/** AI가 쓴 후기 요약에서 좋은 점과 아쉬운 점을 한 줄씩. 저장된 글만 쓰고, 없으면 빈 목록이다. */
export function summaryPoints(state: ProductReviewsState): Point[] {
  if (state.status !== "ready" || !state.summary) return [];
  const { pros, cons } = state.summary;
  const example = state.reviews.some(({ source }) => source === "example") ? " · 예시 후기" : "";
  const point = (tone: Point["tone"], title: string, sentence?: SummarySentence): Point[] =>
    sentence ? [{ tone, text: sentence.text, sub: `${title} · 비슷한 아이 후기 ${sentence.reviewIds.length}개를 AI가 요약했어요${example}` }] : [];
  return [...point("good", "좋았어요", pros?.[0]), ...point("warn", "아쉬웠어요", cons?.[0])];
}

/** 다리를 끼우는 옷인지. 상품에 적혀 있지 않으면 null */
export function legPoint(tags: string[], dog: MemberDog | null): Point | null {
  const has = (...names: string[]) => tags.some((tag) => names.includes(tag));
  const dislikes = dog?.preferences.dislike.some((value) => normalizeTagName(value) === "다리 끼움");
  if (has("no_leg_insertion", "다리 끼움 없음")) {
    return { tone: "good", text: "다리를 끼우지 않아요", sub: dislikes ? `${withParticle(dog!.name, "이", "가")} 싫어하는 다리 끼우는 옷이 아니에요` : undefined };
  }
  if (!has("leg_insertion", "다리 끼움", "all_in_one", "올인원")) return null;
  return dislikes
    ? { tone: "warn", text: "다리를 끼우는 옷이에요", sub: `${withParticle(dog!.name, "이", "가")} 싫어한다고 적어 둔 옷이에요` }
    : { tone: "good", text: "다리를 끼워서 입어요" };
}
