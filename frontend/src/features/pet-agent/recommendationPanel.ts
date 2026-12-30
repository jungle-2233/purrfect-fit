import type { ChatSession, ShoppingProduct, ShoppingRow, ShoppingTurnResponse } from "./types";
import type { Turn } from "./talkStore";

export interface BagView {
  key?: string;
  manual?: boolean;
  lastAnswer?: ShoppingTurnResponse;
  target?: ShoppingTurnResponse["panelTarget"];
}

/** 진행 이벤트는 같은 요청이다. 중단하면 이전 답변 객체가 돌아오므로 다시 이동하지 않는다. */
export function nextBagView(view: BagView, turn: Turn, rows: ShoppingRow[]): BagView {
  const key = rows.length > 1 && rows.some(row => row.key === view.key) ? view.key : undefined;
  const manual = turn.status === "sending" && view.manual;
  if (turn.status === "answered" && turn.answer !== view.lastAnswer) {
    const target = turn.answer.panelTarget;
    const lastAnswer = turn.answer;
    if (view.manual || !target) return { key, lastAnswer };
    if (target.key === "all") return { lastAnswer, target };
    if (rows.some(row => row.key === target.key)) {
      return { key: rows.length > 1 ? target.key : undefined, lastAnswer, target };
    }
    return { key, lastAnswer };
  }

  if (key !== view.key || (!manual && view.manual) || (turn.status !== "answered" && view.target)) {
    return { key, manual, lastAnswer: view.lastAnswer };
  }
  return view;
}

/** 표가 없으면 undefined(미전송 선택 확인 후 생략), 표에서 모두 해제했으면 {}(이전 선택 무시). */
export function regularSelections(panel: ShoppingTurnResponse | null) {
  if (!panel?.table?.length) return;
  return Object.fromEntries(panel.table.filter(row => row.key !== "stock" && row.selectedIds.length)
    .map(row => [row.key, row.selectedIds]));
}

export function restoredPanel(chat: ChatSession, selections?: Record<string, string[]>): ShoppingTurnResponse | null {
  if (!chat.table?.length) return null;
  const table = chat.table.map(row => {
    if (!selections || row.key === "stock") return row;
    const isValid = (id: string) => row.cards.some(card => card.productId === id && card.bucket === "recommended");
    return { ...row, selectedIds: (selections[row.key] ?? []).filter(isValid) };
  });
  const cards = [...new Map(chat.table.flatMap(row => row.cards).map(c => [c.productId, c])).values()];
  return {
    petId: chat.petId, sessionId: chat.sessionId, table,
    status: "evaluated", reply: chat.messages.at(-1)?.text ?? "", quickReplies: [],
    conditions: [], activeConditions: chat.activeConditions,
    result: {
      recommended: cards.filter(c => c.bucket === "recommended"),
      needsCheck: cards.filter(c => c.bucket === "needs_check"),
      excluded: cards.filter(c => c.bucket === "excluded"),
    },
  };
}

/** 품절 후보는 판정이 바뀌어도 서버가 보낸 자리에서 보여 준다. */
export function bagGroups(answer: ShoppingTurnResponse | null, activeKey?: string) {
  const stock = answer?.table?.find(row => row.key === "stock");
  const stockIds = new Set(stock?.cards.map(card => card.productId));
  const regular = (item: ShoppingProduct) => !stockIds.has(item.productId);
  const active = answer?.table?.find(row => row.key !== "stock" && row.key === activeKey);
  const cards = active?.cards.filter(regular);
  // 전체 목록에서 선택·옵션을 관리하므로 같은 판정이면 같은 상품 객체를 사용한다.
  function group(bucket: "recommended" | "needs_check" | "excluded", items: ShoppingProduct[] = []) {
    if (!cards) return items.filter(regular);

    return cards.filter(card => card.bucket === bucket)
      .map(card => items.find(item => item.productId === card.productId) ?? card);
  }

  const excluded = group("excluded", answer?.result?.excluded);
  return {
    stock: active ? undefined : stock,
    recommended: group("recommended", answer?.result?.recommended),
    needsCheck: group("needs_check", answer?.result?.needsCheck),
    excluded,
    hasAllergyExclusion: excluded.some(item => item.allergy.status === "has"),
  };
}

export function regularCardNotice(answer: ShoppingTurnResponse | null, productId: string) {
  for (const row of answer?.table ?? []) {
    if (row.key !== "stock" && row.notices?.[productId]) return row.notices[productId];
  }
}

const parts = { neck: "목둘레", chest: "가슴둘레", back: "등길이" };
const checks = {
  leg_insertion: { conflict: "다리를 끼워 입는 옷이에요.", unknown: "다리를 끼우는 방식인지 확인해 주세요." },
  rustling: { conflict: "바스락거리는 소재예요.", unknown: "바스락거리는 소재인지 확인해 주세요." },
  thickness_thick: { conflict: "두꺼운 옷이에요.", unknown: "두께를 확인해 주세요." },
};
export const ALLERGY_PROMPT = "반려견의 알레르기 정보를 등록해 주세요.";
const allergyChecks = {
  pet_allergy_unknown: ALLERGY_PROMPT,
  no_ingredients: "원료 정보가 없어 원료표 확인이 필요해요.",
  unlisted_allergy: "등록된 알레르기 중 대조하지 못한 항목이 있어요. 원료표를 확인해 주세요.",
  unread_ingredient: "확인되지 않은 원료가 있어요. 원료표를 확인해 주세요.",
  egg_with_chicken: "닭을 피한다면 계란 원료도 확인해 주세요.",
};

const allergyBadges = {
  pet_allergy_unknown: null, // 목록 위에서 한 번만 안내한다
  no_ingredients: "원료 확인 필요",
  unlisted_allergy: "알레르기 확인 필요",
  unread_ingredient: "원료 확인 필요",
  egg_with_chicken: "계란 확인 필요",
};

function allergyReasons({ allergy }: ShoppingProduct): string[] {
  if (allergy.status === "unknown") return [(allergy.reasonCode && allergyChecks[allergy.reasonCode]) || "원료표를 확인해 주세요."];
  if (allergy.status !== "safe") return [];
  const registered = allergy.registeredStatus === "none"
    ? "등록된 알레르기가 없어요."
    : "등록된 알레르기와 충돌하는 원료가 확인되지 않았어요.";
  return allergy.checkedExclusions.length
    ? [registered, `등록 원료에서 ${allergy.checkedExclusions.join(", ")} 성분을 찾지 못했어요.`]
    : [registered];
}

/** 카드의 짧은 알레르기 배지와 나머지 안내. 배지로 줄인 문장은 안내에서 뺀다. */
export function cardSummary(item: ShoppingProduct, needsCheck: boolean, fitting?: string) {
  const { allergy } = item;
  const hidden = allergyReasons(item);
  // 바로 살 수 있는 추천 사이즈는 fitReasons로 따로 보여 준다
  const fit = fitReasons(item, needsCheck).length ? sizeReason(item.size, needsCheck) : null;
  if (fit) hidden.push(fit);
  const notes = cardReasons(item, needsCheck).filter((reason) => !hidden.includes(reason));
  if (fitting) notes.unshift(fitting);
  if (allergy.status === "unknown") {
    const text = allergy.reasonCode ? allergyBadges[allergy.reasonCode] : "원료 확인 필요";
    return { badge: text ? { isSafe: false, text } : null, notes };
  }
  if (allergy.status !== "safe") {
    const badge = sizeBadge(item.size, needsCheck);
    const reason = sizeReason(item.size, needsCheck);
    return { badge, notes: badge ? notes.filter((note) => note !== reason) : notes };
  }
  const names = [...new Set([...(allergy.checkedAllergies ?? []), ...allergy.checkedExclusions])]; // 서버가 먼저 배포되지 않았으면 이름이 없다
  const text = names.length ? `${names.join("·")} 없음`
    : allergy.registeredStatus === "none" ? "등록된 알레르기 없음" : "알레르기 원료 없음";
  return { badge: { isSafe: true, text }, notes };
}

/** 사이즈 알약을 눌렀을 때 보여 줄 추천 이유. 바로 살 수 있는 추천 사이즈가 없으면 비어 있다. */
export function fitReasons({ size }: ShoppingProduct, needsCheck: boolean): string[] {
  if (needsCheck || size.status !== "fit" || size.availability !== "available" || !size.recommendedSizeLabel) return [];
  const slack = (part: keyof typeof parts, cm: number) =>
    cm > 0 ? `${parts[part]} ${cm}cm 여유 있어요` : `${parts[part]} 여유 없이 딱 맞아요`;
  const { limitingPart, slackCm, chestSlackCm } = size;
  return [
    `${size.recommendedSizeLabel} 사이즈가 맞아요`,
    ...(chestSlackCm != null ? [slack("chest", chestSlackCm)] : []),
    ...(limitingPart && slackCm != null && (limitingPart !== "chest" || chestSlackCm == null) ? [slack(limitingPart, slackCm)] : []),
    "지금 구매할 수 있어요",
  ];
}

function sizeReason(size: ShoppingProduct["size"], needsCheck: boolean) {
  if (size.status === "unknown") {
    return size.missingDogParts.length ? "반려견의 치수를 입력해 주세요." : "상품 치수표를 확인해 주세요.";
  }
  if (size.status === "ambiguous") {
    const { closestSizeLabel, chestSlackCm } = size;
    if (closestSizeLabel && chestSlackCm != null) {
      const measure = chestSlackCm < 0 ? `가슴 ${-chestSlackCm}cm 부족` : `가슴 여유 ${chestSlackCm}cm`;
      return `${closestSizeLabel} · ${measure} · 애매`;
    }
    return "사이즈가 경계에 있어요. 상세 치수를 확인해 주세요.";
  }
  if (size.status !== "fit") return null;

  const label = size.recommendedSizeLabel ? `${size.recommendedSizeLabel} 사이즈` : "추천 사이즈";
  if (size.availability === "sold_out") return `${label}는 현재 품절이에요.`;
  if (size.availability === "unlinked") return `${label}의 구매 옵션을 확인해 주세요.`;
  if (size.recommendedSizeLabel && size.chestSlackCm != null) {
    return [`${size.recommendedSizeLabel} · 가슴 여유 ${size.chestSlackCm}cm · 맞음`,
      !needsCheck && size.availability === "available" && "구매 가능"].filter(Boolean).join(" · ");
  }
  const slack = size.limitingPart && size.slackCm != null ? `${parts[size.limitingPart]} ${size.slackCm}cm 여유` : null;
  return [label, slack, !needsCheck && size.availability === "available" && "구매 가능"].filter(Boolean).join(" · ");
}

/** 옷 카드는 알레르기 대신 사이즈를 배지로 보여 준다. 품절처럼 설명이 필요한 상태는 문장으로 남긴다. */
function sizeBadge(size: ShoppingProduct["size"], needsCheck: boolean) {
  if (size.status === "unknown") {
    return { isSafe: false, text: size.missingDogParts.length ? "반려견 치수 입력 필요" : "치수표 확인 필요" };
  }
  if (size.status === "ambiguous") {
    const isMeasured = size.closestSizeLabel && size.chestSlackCm != null;
    return { isSafe: false, text: (isMeasured && sizeReason(size, needsCheck)) || "사이즈 확인 필요" };
  }
  return null; // 맞는 사이즈는 fitReasons 알약으로 보여 준다
}

export function cardReasons(item: ShoppingProduct, needsCheck: boolean) {
  const reasons: string[] = [];
  const { size, allergy, preferenceChecks } = item;
  for (const code of Object.keys(checks) as (keyof typeof checks)[]) {
    const status = preferenceChecks?.[code];
    if (status) reasons.push(checks[code][status]);
  }
  reasons.push(...allergyReasons(item));
  if (item.verifiedFeedingPurpose === "training_treat") reasons.push("확인된 급여 용도: 훈련용 간식");
  const fit = sizeReason(size, needsCheck);
  if (fit) reasons.push(fit);
  if (!needsCheck && size.status === "not_applicable" && allergy.status === "not_applicable") {
    reasons.push("찾으신 조건으로 골라봤어요.");
  }
  return reasons;
}

/** 상품마다 되풀이하지 않고 목록 위에서 한 번만 안내할 상품인지 */
export const needsPetAllergy = ({ allergy }: ShoppingProduct) => allergy.reasonCode === "pet_allergy_unknown";

export function exclusionReason(item: ShoppingProduct) {
  if (item.allergy.status === "has") return `알레르기 또는 제외 원료 포함: ${item.allergy.matchedIngredients.join(", ")}`;
  if (item.size.status === "unfit") return "맞는 사이즈가 없어요.";
  if (item.isSoldOut) return "현재 품절이에요.";
  return "요청한 조건에 맞지 않아요.";
}

export function nextAction(answer: ShoppingTurnResponse) {
  const { result } = answer;
  if (!result || result.recommended.length) return null;
  const firstCheck = result.needsCheck[0];
  if (firstCheck) return regularCardNotice(answer, firstCheck.productId) ?? cardReasons(firstCheck, true)[0];
  if (result.excluded.length) return "아래에서 제외한 이유를 확인해 주세요.";
  return "다른 조건으로도 찾아볼 수 있어요.";
}

export function mentionsProduct(message: string, name: string) {
  const normalizedName = name.replace(/\s/g, "");
  return normalizedName.length > 0 && message.replace(/\s/g, "").includes(normalizedName);
}

export function nextPanel(
  previous: ShoppingTurnResponse | null,
  answer: ShoppingTurnResponse,
): ShoppingTurnResponse | null {
  if (answer.status === "evaluated" && answer.result) return answer;
  if (previous?.petId !== answer.petId || previous.sessionId !== answer.sessionId) return null;
  return previous;
}
