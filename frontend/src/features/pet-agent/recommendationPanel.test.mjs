import test from "node:test";
import assert from "node:assert/strict";
import { bagGroups, checkHint, restoredPanel, nextPanel, mentionsProduct, cardReasons, cardSummary, exclusionReason, needsPetAllergy, nextAction, nextBagView } from "./recommendationPanel.ts";

test("새 응답에만 이동하고 대기 중 직접 고른 탭과 취소 전 위치를 지킨다", () => {
  const rows = [{ key: "coat" }, { key: "food" }];
  const sending = { status: "sending" };
  const reply = { status: "answered", answer: { panelTarget: { key: "food", productId: "a" } } };
  const manual = { key: "coat", manual: true };
  const kept = nextBagView(manual, reply, rows);
  assert.equal(kept.key, "coat");
  assert.equal(kept.target, undefined);
  assert.equal(nextBagView(nextBagView(kept, sending, rows), reply, rows).key, "coat");

  const focused = nextBagView(kept, { ...reply, answer: { ...reply.answer } }, rows);
  assert.equal(focused.key, "food");
  assert.equal(focused.target.productId, "a");
  assert.equal(nextBagView(focused, { status: "answered", answer: {} }, rows).key, "food");
  assert.equal(nextBagView(focused, { status: "answered", answer: { panelTarget: { key: "all" } } }, rows).key, undefined);
  assert.equal(nextBagView(focused, sending, [rows[0]]).key, undefined);
});

test("품목 탭은 같은 카테고리도 구분하고 전체 목록의 선택·옵션 대상은 유지한다", () => {
  const card = (productId, bucket) => ({ productId, bucket, category: "clothes", allergy: { status: "none" } });
  const table = [
    { key: "stock", cards: [card("s", "recommended")] },
    { key: "coat", label: "패딩", cards: [card("a", "recommended"), card("b", "needs_check"), card("c", "excluded")] },
    { key: "vest", label: "조끼", cards: [card("d", "recommended"), card("c", "recommended")] },
  ];
  const answer = restoredPanel({ table, messages: [] });
  const all = bagGroups(answer);
  const coat = bagGroups(answer, "coat");

  assert.deepEqual(coat.recommended, [table[1].cards[0]]);
  assert.equal(coat.recommended[0], all.recommended[0]);
  assert.deepEqual(coat.needsCheck, [table[1].cards[1]]);
  assert.deepEqual(coat.excluded, [table[1].cards[2]]);
  assert.equal(coat.stock, undefined);
  assert.deepEqual(bagGroups(answer, "gone"), all);
  assert.equal(all.recommended.length, 3);
});

test("재조회 시 일반 선택과 해제를 복원하고 재판정된 부적합 상품은 해제한다", () => {
  const chat = { messages: [], table: [
    { key: "stock", selectedIds: ["original"], cards: [] },
    { key: "food", selectedIds: ["a"], cards: ["b", "d"].map(productId => ({ productId, bucket: "recommended" })) },
    { key: "coat", selectedIds: [], cards: [{ productId: "c", bucket: "needs_check" }] },
  ] };
  const restored = restoredPanel(chat, { food: ["b", "gone", "d"], stock: ["other"], coat: ["c"] });
  assert.deepEqual(restored.table.map(row => row.selectedIds), [["original"], ["b", "d"], []]);
  assert.deepEqual(restoredPanel(chat, {}).table[1].selectedIds, []);
  assert.deepEqual(restoredPanel(chat).table[1].selectedIds, ["a"]);
});

test("교체 상태 없음과 미검증 응답을 구분하고, 최신 교체 조건과 일반 품목을 함께 반영한다", () => {
  const identity = { petId: "pet", sessionId: "session" };
  const regular = { key: "food", selectedIds: ["food"], cards: [{ productId: "food", bucket: "recommended" }] };
  const stock = { key: "stock", cards: [{ productId: "alternative", price: 28000, bucket: "recommended" }] };
  const replacement = { unitPrice: 28000, offerRevision: "rev" };
  const old = restoredPanel({ ...identity, table: [stock, regular], replacement, messages: [] });
  assert.equal(old.replacement, replacement);
  const unchanged = { ...identity, status: "clarification", table: [], reply: "설명", result: null };
  assert.equal(nextPanel(old, unchanged), old);
  const checked = nextPanel(old, { ...unchanged, replacement: null, replacementUnavailable: true });
  assert.deepEqual(checked.table, [regular]);
  assert.equal(checked.replacement, null);
  assert.equal(nextPanel(old, { ...unchanged, petId: "other" }), null);

  const newStock = { ...stock, cards: [{ ...stock.cards[0], price: 30000 }] };
  const changed = nextPanel(old, { ...unchanged, table: [newStock, regular], replacement: null, replacementUnavailable: true });
  assert.equal(changed.table[0].cards[0].price, 30000);
  assert.equal(changed.replacement, null);
  const approved = { approved: true, approvalId: "applied" };
  assert.equal(restoredPanel({ ...identity, table: [], replacement: approved, messages: [] }).replacement, approved);
});
test("품절 교체 후보를 빼고 일반 목록의 알레르기 제외 여부를 판별한다", () => {
  const chicken = { productId: "a", allergy: { status: "has", matchedIngredients: ["닭"] } };
  const other = { productId: "b", allergy: { status: "not_applicable" }, isSoldOut: true };
  const result = { recommended: [], needsCheck: [], excluded: [other, chicken] };
  const groups = bagGroups({ result });
  assert.equal(groups.hasAllergyExclusion, true);
  assert.deepEqual(groups.excluded, [other, chicken]);
  assert.match(exclusionReason(chicken), /닭/);
  const stock = bagGroups({ result, table: [{ key: "stock", cards: [chicken] }] });
  assert.equal(stock.hasAllergyExclusion, false);
  assert.deepEqual(stock.excluded, [other]);
  assert.equal(bagGroups(null).hasAllergyExclusion, false);
});

test("확인이 필요한 묶음은 확인할 내용을 한 줄로 알린다", () => {
  const item = (size, allergy) => ({ size: { status: size }, allergy: { status: allergy } });
  const coat = item("unknown", "not_applicable");
  const treat = item("not_applicable", "unknown");
  assert.equal(checkHint([coat]), "사이즈를 확인해 주세요");
  assert.equal(checkHint([treat]), "원료를 확인해 주세요");
  assert.equal(checkHint([treat, coat]), "사이즈나 원료를 확인해 주세요");
  assert.equal(checkHint([item("fit", "safe")]), "상세 정보를 확인해 주세요");
});

test("품절이어도 제외 원료가 우선이고 추천 불가 안내는 화면에서 정한다", () => {
  const excluded = { isSoldOut: true, allergy: { status: "has", matchedIngredients: ["닭"] } };
  assert.match(exclusionReason(excluded), /닭/);
  assert.match(nextAction({ result: { recommended: [], needsCheck: [], excluded: [excluded] } }), /제외/);
  assert.equal(nextAction({ result: null }), null);
});

test("확인이 필요한 상품은 일반 행의 용도별 안내를 복원해서도 보여 준다", () => {
  const shoe = { productId: "shoe", bucket: "needs_check",
    size: { status: "unknown", missingDogParts: [] }, allergy: { status: "not_applicable" } };
  const notice = "발길이와 발볼을 확인해 주세요.";
  const chat = { messages: [], table: [
    { key: "request:1", selectedIds: [], cards: [shoe], notices: { shoe: notice } },
  ] };
  assert.equal(nextAction(restoredPanel(chat)), notice);
  assert.equal(nextAction(restoredPanel({ ...chat, table: [{ ...chat.table[0], key: "stock" }] })),
    "상품 치수표를 확인해 주세요.");
});

test("애매한 조끼 카드에 가장 가까운 사이즈와 가슴 여유를 표시한다", () => {
  const size = { status: "ambiguous", closestSizeLabel: "M", chestSlackCm: 1 };
  const reasons = (measurement) => cardReasons({
    size: { ...size, ...measurement }, allergy: { status: "not_applicable" }, preferenceChecks: {},
  }, true);
  assert.deepEqual(reasons({}), ["M · 가슴 여유 1cm · 애매"]);
  assert.deepEqual(reasons({ chestSlackCm: 0 }), ["M · 가슴 여유 0cm · 애매"]);
  assert.deepEqual(reasons({ chestSlackCm: -1 }), ["M · 가슴 1cm 부족 · 애매"]);
  assert.match(reasons({ chestSlackCm: null })[0], /상세 치수를 확인/);
  assert.deepEqual(reasons({ status: "fit", recommendedSizeLabel: "M", chestSlackCm: 3,
    limitingPart: "back", slackCm: 1 }), ["M · 가슴 여유 3cm · 맞음"]);
});

test("알레르기 없음과 등록 원료 대조를 구분한다", () => {
  const item = { size: { status: "not_applicable" }, allergy: { status: "safe",
    checkedExclusions: [], registeredStatus: "none" }, preferenceChecks: {} };
  assert.deepEqual(cardReasons(item, false), ["등록된 알레르기가 없어요."]);
});

test("원료 판정과 확인한 훈련 용도를 최초 카드와 복원 카드에 각각 표시한다", () => {
  const purpose = "확인된 급여 용도: 훈련용 간식";
  const snack = { productId: "snack", category: "snack", tags: ["training_treat"],
    size: { status: "not_applicable" }, verifiedFeedingPurpose: "training_treat" };
  for (const [bucket, allergy, badge] of [
    ["recommended", { status: "safe", registeredStatus: "none", checkedExclusions: [] }, "등록된 알레르기 없음"],
    ["needs_check", { status: "unknown", reasonCode: "no_ingredients" }, "원료 확인 필요"],
  ]) {
    const item = { ...snack, bucket, allergy };
    const needsCheck = bucket === "needs_check";
    const panel = restoredPanel({ messages: [], table: [{ key: "1", cards: [item], selectedIds: [] }] });
    const restored = panel.result[needsCheck ? "needsCheck" : "recommended"][0];
    for (const card of [item, restored]) {
      assert.equal(cardSummary(card, needsCheck).badge.text, badge);
      assert.deepEqual(cardSummary(card, needsCheck).notes, [purpose]);
      assert.ok(cardReasons(card, needsCheck).includes(purpose));
    }
    assert.deepEqual(cardSummary({ ...item, verifiedFeedingPurpose: null }, needsCheck).notes, []);
  }
});

test("일반 상품 안내는 전문 판정이 모두 비적용인 추천 카드에만 붙인다", () => {
  const item = { size: { status: "not_applicable" }, allergy: { status: "not_applicable" },
    matchedLikes: [], preferenceChecks: {} };
  assert.deepEqual(cardReasons(item, false), ["찾으신 조건으로 골라봤어요."]);
  const snack = { ...item, allergy: { status: "safe", checkedExclusions: ["닭"] } };
  assert.match(cardReasons(snack, false).join(" "), /닭/);
  assert.match(cardReasons({ ...item, allergy: { status: "unknown", reasonCode: "no_ingredients" } }, true)[0], /원료/);
  const coat = { ...item, size: { status: "fit", recommendedSizeLabel: "M", availability: "available",
    limitingPart: "chest", slackCm: 2 }, preferenceChecks: { leg_insertion: "unknown" } };
  assert.match(cardReasons(coat, true).join(" "), /다리.*M.*가슴둘레 2cm/);
  assert.doesNotMatch(cardReasons(coat, true).join(" "), /구매 가능/);
  const { notes } = cardSummary(coat, true);
  assert.match(notes.join(" "), /다리/);
  assert.doesNotMatch(notes.join(" "), /구매 가능/);
});

test("카드의 알레르기 문장은 비교한 원료 이름을 넣은 짧은 배지로 바꾼다", () => {
  const card = (allergy, needsCheck = false) => cardSummary({
    size: { status: "not_applicable" }, preferenceChecks: {},
    allergy: { checkedAllergies: [], checkedExclusions: [], ...allergy },
  }, needsCheck);
  const safe = { status: "safe", registeredStatus: "has", checkedAllergies: ["닭", "소"] };
  assert.deepEqual(card(safe), { badge: { isSafe: true, text: "닭·소 없음" }, notes: [] });
  assert.equal(card({ ...safe, checkedExclusions: ["소", "밀"] }).badge.text, "닭·소·밀 없음");
  assert.equal(card({ status: "safe", registeredStatus: "none" }).badge.text, "등록된 알레르기 없음");
  assert.equal(card({ ...safe, checkedAllergies: undefined }).badge.text, "알레르기 원료 없음");
  assert.deepEqual(card({ status: "unknown", reasonCode: "unread_ingredient" }, true),
    { badge: { isSafe: false, text: "원료 확인 필요" }, notes: [] });
  assert.equal(card({ status: "unknown", reasonCode: null }, true).badge.text, "원료 확인 필요");
  assert.deepEqual(card({ status: "unknown", reasonCode: "pet_allergy_unknown" }, true), { badge: null, notes: [] });
  assert.deepEqual(card({ status: "not_applicable" }), { badge: null, notes: ["찾으신 조건으로 골라봤어요."] });
});

test("옷 카드의 사이즈 문장도 짧은 배지로 바꾸고, 품절과 착용 방식 안내는 문장으로 남긴다", () => {
  const card = (size, needsCheck = true, preferenceChecks = {}) => cardSummary({
    allergy: { status: "not_applicable" }, preferenceChecks, size: { missingDogParts: [], ...size },
  }, needsCheck);
  const badge = (isSafe, text) => ({ badge: { isSafe, text }, notes: [] });
  assert.deepEqual(card({ status: "unknown" }), badge(false, "치수표 확인 필요"));
  assert.deepEqual(card({ status: "unknown", missingDogParts: ["back"] }), badge(false, "반려견 치수 입력 필요"));
  assert.deepEqual(card({ status: "ambiguous" }), badge(false, "사이즈 확인 필요"));
  assert.deepEqual(card({ status: "ambiguous", closestSizeLabel: "M", chestSlackCm: 1 }), badge(false, "M · 가슴 여유 1cm"));
  const fit = { status: "fit", recommendedSizeLabel: "M", chestSlackCm: 3, availability: "available" };
  assert.deepEqual(card(fit, false), badge(true, "M 잘 맞아요"));
  assert.deepEqual(card({ ...fit, availability: "sold_out" }, false), { badge: { isSafe: true, text: "M 잘 맞아요" }, notes: ["M 사이즈는 현재 품절이에요."] });
  assert.deepEqual(card(fit), badge(true, "M 잘 맞아요"));
  const unsure = card({ status: "unknown" }, true, { leg_insertion: "unknown" });
  assert.equal(unsure.badge.text, "치수표 확인 필요");
  assert.match(unsure.notes.join(), /다리/);
});

test("아이의 알레르기를 몰라 확인하지 못한 상품만 등록 안내 대상이다", () => {
  assert.ok(needsPetAllergy({ allergy: { status: "unknown", reasonCode: "pet_allergy_unknown" } }));
  assert.ok(!needsPetAllergy({ allergy: { status: "unknown", reasonCode: "no_ingredients" } }));
});

const answer = { petId: "dog", sessionId: "one", status: "evaluated",
  result: { recommended: [{ productId: "a" }], needsCheck: [], excluded: [] } };

test("대화에서 이름을 언급한 상품만 강조한다", () => {
  assert.ok(mentionsProduct("하네스 패딩은 어때?", "하네스\n패딩"));
  assert.ok(!mentionsProduct("하네스 패딩은 어때?", "다른 패딩"));
  assert.ok(!mentionsProduct("", "패딩"));
});

test("후속 질문은 기존 카드를 유지하고 정상 0건은 교체한다", () => {
  const panel = nextPanel(null, answer);
  assert.equal(panel, answer);
  const question = { ...answer, status: "clarification", result: null };
  assert.equal(nextPanel(panel, question), panel);
  const empty = { ...answer, result: { ...answer.result, recommended: [] } };
  assert.equal(nextPanel(panel, empty), empty);
  assert.equal(nextPanel(null, question), null);
});

test("대화나 반려견이 바뀌면 이전 결과를 가져오지 않는다", () => {
  const question = { ...answer, status: "clarification", result: null };
  assert.equal(nextPanel(answer, { ...question, sessionId: "two" }), null);
  assert.equal(nextPanel(answer, { ...question, petId: "other" }), null);
});

test("옷을 입히면 사이즈 배지 하나만 입힌 사이즈의 판정으로 바꾼다", () => {
  const card = (size, fitting, needsCheck = true) => cardSummary({
    allergy: { status: "not_applicable" }, preferenceChecks: {}, size: { missingDogParts: [], ...size },
  }, needsCheck, fitting);
  const worn = (text, isSafe = false) => ({ isSafe, text });
  const unsure = { status: "ambiguous", closestSizeLabel: "M", chestSlackCm: 9 };
  for (const badge of [worn("M 조금 커요"), worn("L 커요"), worn("M · 가슴 여유 5cm")]) {
    assert.deepEqual(card(unsure, badge), { badge, notes: [] });
  }
  const fit = { status: "fit", recommendedSizeLabel: "M", chestSlackCm: 3, availability: "available" };
  const medium = worn("M 잘 맞아요", true);
  const large = worn("L 조금 커요");
  assert.deepEqual(card(fit, medium, false), { badge: medium, notes: [] });
  assert.deepEqual(card(fit, large, false), { badge: large, notes: [] });
  assert.deepEqual(card(fit, medium), { badge: medium, notes: [] });
  assert.deepEqual(card({ ...fit, availability: "sold_out" }, large, false), { badge: large, notes: ["M 사이즈는 현재 품절이에요."] });
  assert.equal(card({ status: "unknown" }, worn("M 확인 필요")).badge.text, "치수표 확인 필요");
});
