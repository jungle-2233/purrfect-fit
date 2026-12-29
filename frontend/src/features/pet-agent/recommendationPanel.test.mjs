import test from "node:test";
import assert from "node:assert/strict";
import { bagGroups, nextPanel, mentionsProduct, cardReasons, cardSummary, exclusionReason, fitReasons, needsPetAllergy, nextAction } from "./recommendationPanel.ts";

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

test("품절이어도 제외 원료가 우선이고 추천 불가 안내는 화면에서 정한다", () => {
  const excluded = { isSoldOut: true, allergy: { status: "has", matchedIngredients: ["닭"] } };
  assert.match(exclusionReason(excluded), /닭/);
  assert.match(nextAction({ result: { recommended: [], needsCheck: [], excluded: [excluded] } }), /제외/);
  assert.equal(nextAction({ result: null }), null);
});

test("알레르기 없음과 등록 원료 대조를 구분한다", () => {
  const item = { size: { status: "not_applicable" }, allergy: { status: "safe",
    checkedExclusions: [], registeredStatus: "none" }, preferenceChecks: {} };
  assert.deepEqual(cardReasons(item, false), ["등록된 알레르기가 없어요."]);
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

test("바로 살 수 있는 추천 사이즈의 이유만 팝오버로 옮기고, 품절이나 확인할 내용은 카드에 남긴다", () => {
  const coat = (size = {}) => ({ allergy: { status: "not_applicable" }, preferenceChecks: {},
    size: { status: "fit", recommendedSizeLabel: "M", availability: "available", limitingPart: "neck", slackCm: 2, ...size } });
  assert.deepEqual(fitReasons(coat(), false), ["M 사이즈가 맞아요", "목둘레 2cm 여유 있어요", "지금 구매할 수 있어요"]);
  assert.deepEqual(cardSummary(coat(), false).notes, []);
  assert.equal(fitReasons(coat({ limitingPart: "back", slackCm: 0 }), false)[1], "등길이 여유 없이 딱 맞아요");
  assert.equal(fitReasons(coat({ limitingPart: null, slackCm: null }), false).length, 2);
  for (const [item, needsCheck] of [[coat({ availability: "sold_out" }), false], [coat({ status: "unknown", missingDogParts: [] }), true], [coat(), true]]) {
    assert.deepEqual(fitReasons(item, needsCheck), []);
    assert.equal(cardSummary(item, needsCheck).notes.length, 1);
  }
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
