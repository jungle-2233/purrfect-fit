import test from "node:test";
import assert from "node:assert/strict";
import { nextPanel, mentionsProduct, cardReasons, exclusionReason, needsPetAllergy, nextAction } from "./recommendationPanel.ts";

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
