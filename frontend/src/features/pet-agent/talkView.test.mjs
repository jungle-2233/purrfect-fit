import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(name.startsWith("./") && !name.endsWith(".ts") ? `${name}.ts` : name, context);
  },
});
const { bubbleText, opensTalk, replacementState } = await import("./talkView.ts");

const answered = (answer) => ({ status: "answered", text: "겨울 옷", answer });

test("말풍선에는 답변에서 가장 중요한 한 문장만 넣는다", () => {
  assert.equal(bubbleText(answered({ reply: "겨울 옷을 골랐어요. 간식도 찾아드릴까요?\n비교 | 조끼 | 가벼워요" })), "간식도 찾아드릴까요?");
  assert.equal(bubbleText({ status: "sending", text: "겨울 옷", progress: [] }), "고르고 있어요, 멍!");
});

test("탐색 중에는 품목을, 완료하거나 다시 열면 답변의 핵심 문장을 보여 준다", () => {
  const guidance = "먼저 살펴볼 품목: 이동가방, 물그릇.";
  const headline = "이동 중에는 접이식 물그릇이 편해요.";
  const reply = `${guidance}\n${headline} 물도 챙겨 주세요.`;
  assert.equal(bubbleText({ status: "sending", text: "여행 준비", progress: [], guidance }), guidance);
  assert.equal(bubbleText(answered({ reply })), headline);
  assert.equal(bubbleText({ status: "restored", text: "여행 준비", reply }), headline);
  assert.equal(bubbleText(answered({ reply: `${reply}\n차로 가시나요?` })), "차로 가시나요?");
});

test("상품이 없거나 대화에서 누를 것이 있으면 대화를 먼저 펼친다", () => {
  const done = answered({ status: "recommendation", reply: "골랐어요." });
  assert.equal(opensTalk(done, true), false);
  assert.equal(opensTalk(done, false), true);
  assert.equal(opensTalk({ status: "sending", text: "", progress: [] }, true), false);
  assert.equal(opensTalk(answered({ status: "clarification", reply: "어떤 옷이요?", quickReplies: ["패딩"] }), true), true);
  assert.equal(opensTalk({ status: "failed", text: "", message: "다시 시도해 주세요." }, true), true);
  assert.equal(opensTalk({ status: "restored", text: "", reply: "골랐어요." }, true), false);
  assert.equal(opensTalk({ status: "restored", text: "", reply: "골랐어요.", unsent: "간식" }, true), true);
});

test("말풍선은 교체 이야기일 때만 답변 대신 교체 결과를 알린다", () => {
  const notice = "교체는 승인됐어요. 장바구니 적용은 확인하지 못했어요.";
  const bubble = (turn, panel) => bubbleText(turn, replacementState(turn, panel, notice));
  const restored = { status: "restored", text: "", reply: "골랐어요." };
  const offered = answered({ reply: "교체할까요?", replacement: { approved: false } });
  assert.equal(bubble(answered({ reply: "교체했어요.", replacement: { approved: true } }), null), notice);
  assert.equal(bubble(restored, null), notice);
  assert.equal(bubble(offered, null), "교체할까요?");
  assert.equal(bubble(offered, { replacementUnavailable: true }), "이전 제안은 승인할 수 없어요.");
  assert.equal(bubble(answered({ reply: "간식이에요." }), { replacementUnavailable: true }), "간식이에요.");
  assert.equal(bubble({ status: "sending", text: "", progress: [] }, null), "고르고 있어요, 멍!");
});
