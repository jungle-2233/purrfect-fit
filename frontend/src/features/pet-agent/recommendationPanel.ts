import type { SizeBadge } from "./try-on/sizeText";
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
  return panelFromTable({
    ...chat, status: "evaluated", reply: chat.messages.at(-1)?.text ?? "", quickReplies: [],
    conditions: [], result: null,
  }, selections);
}

function panelFromTable(answer: ShoppingTurnResponse, selections?: Record<string, string[]>): ShoppingTurnResponse | null {
  if (!answer.table?.length && !answer.replacement && !answer.replacementUnavailable) return null;
  const table = (answer.table ?? []).map(row => {
    if (!selections || row.key === "stock") return row;
    const isValid = (id: string) => row.cards.some(card => card.productId === id && card.bucket === "recommended");
    return { ...row, selectedIds: (selections[row.key] ?? []).filter(isValid) };
  });
  const cards = [...new Map(table.flatMap(row => row.cards).map(c => [c.productId, c])).values()];
  return {
    ...answer, table,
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

/** 카드의 짧은 판정과 나머지 안내. 판정으로 줄인 문장은 안내에서 뺀다. fitting은 입혔거나 추천한 사이즈의 판정이다. */
export function cardSummary(item: ShoppingProduct, needsCheck: boolean, fitting?: SizeBadge) {
  const { allergy } = item;
  const hidden = allergyReasons(item);
  const notes = cardReasons(item, needsCheck).filter((reason) => !hidden.includes(reason));
  if (allergy.status === "unknown") {
    const text = allergy.reasonCode ? allergyBadges[allergy.reasonCode] : "원료 확인 필요";
    return { badge: text ? { isSafe: false, text } : null, notes };
  }
  if (allergy.status !== "safe") {
    const { size } = item;
    const reason = sizeReason(size, needsCheck);
    // 판정하지 못한 옷은 무엇을 확인할지 계속 알려 준다
    const badge = fitting && size.status !== "unknown" ? fitting : sizeBadge(size);
    // 추천 사이즈를 살 수 없다는 안내는 배지가 대신하지 못한다
    if (size.status === "fit" && size.availability !== "available") return { badge, notes };
    return { badge, notes: badge ? notes.filter((note) => note !== reason) : notes };
  }
  const names = [...new Set([...(allergy.checkedAllergies ?? []), ...allergy.checkedExclusions])]; // 서버가 먼저 배포되지 않았으면 이름이 없다
  const text = names.length ? `${names.join("·")} 없음`
    : allergy.registeredStatus === "none" ? "등록된 알레르기 없음" : "알레르기 원료 없음";
  return { badge: { isSafe: true, text }, notes };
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

/** 옷 카드는 알레르기 대신 사이즈를 보여 준다. 부위별 판정(fitting)이 없을 때 쓴다. */
function sizeBadge(size: ShoppingProduct["size"]) {
  if (size.status === "unknown") {
    return { isSafe: false, text: size.missingDogParts.length ? "반려견 치수 입력 필요" : "치수표 확인 필요" };
  }
  if (size.status === "ambiguous") {
    const { closestSizeLabel, chestSlackCm: slack } = size;
    // 어느 부위 때문인지 모르므로 크다, 작다고 말하지 않고 잰 값만 보여 준다
    return { isSafe: false, text: closestSizeLabel && slack != null
      ? `${closestSizeLabel} · ${slack < 0 ? `가슴 ${-slack}cm 부족` : `가슴 여유 ${slack}cm`}` : "사이즈 확인 필요" };
  }
  if (size.status === "fit" && size.recommendedSizeLabel) return { isSafe: true, text: `${size.recommendedSizeLabel} 잘 맞아요` };
  return null;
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

/** 접어 둔 묶음에서 무엇을 확인해야 하는지 한 줄로 알린다 */
export function checkHint(items: ShoppingProduct[]) {
  const size = items.some(item => ["unknown", "ambiguous"].includes(item.size.status));
  const allergy = items.some(item => item.allergy.status === "unknown");
  const target = size && allergy ? "사이즈나 원료를" : size ? "사이즈를" : allergy ? "원료를" : "상세 정보를";
  return `${target} 확인해 주세요`;
}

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

export function emptyBagText(turn: Turn) {
  return turn.status === "answered" && turn.answer.result
    ? nextAction(turn.answer) ?? "조건에 맞는 상품이 없어요."
    : "찾은 상품이 여기에 모여요.";
}

export function mentionsProduct(message: string, name: string) {
  const normalizedName = name.replace(/\s/g, "");
  return normalizedName.length > 0 && message.replace(/\s/g, "").includes(normalizedName);
}

export function nextPanel(
  previous: ShoppingTurnResponse | null,
  answer: ShoppingTurnResponse,
): ShoppingTurnResponse | null {
  if (answer.table?.length) return panelFromTable(answer);
  const sameSession = previous?.petId === answer.petId && previous.sessionId === answer.sessionId;
  if (answer.replacementUnavailable || answer.replacement) {
    // 명시적인 교체 재판정은 이전 stock 행만 대체한다.
    const table = sameSession ? previous.table?.filter(row => row.key !== "stock") : undefined;
    return panelFromTable({ ...answer, table });
  }
  if (answer.status === "evaluated" && answer.result) return answer;
  return sameSession ? previous : null;
}
