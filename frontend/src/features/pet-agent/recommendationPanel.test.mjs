import test from "node:test";
import assert from "node:assert/strict";
import { nextPanel, mentionsProduct } from "./recommendationPanel.ts";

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
