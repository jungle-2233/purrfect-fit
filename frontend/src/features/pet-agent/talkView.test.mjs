import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({ resolve: (name, context, next) => next(name.startsWith("./") && !name.endsWith(".ts") ? `${name}.ts` : name, context) });
const { bubbleText, opensTalk } = await import("./talkView.ts");

const answered = (answer) => ({ status: "answered", text: "겨울 옷", answer });

test("말풍선에는 답변에서 가장 중요한 한 문장만 넣는다", () => {
  assert.equal(bubbleText(answered({ reply: "겨울 옷을 골랐어요. 간식도 찾아드릴까요?\n비교 | 조끼 | 가벼워요" })), "간식도 찾아드릴까요?");
  assert.equal(bubbleText({ status: "sending", text: "겨울 옷", progress: [] }), "고르고 있어요, 멍!");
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
