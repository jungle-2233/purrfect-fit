import assert from "node:assert/strict";
import test from "node:test";
import { talkNotice } from "./talkNotice.ts";

const answered = (answer) => ({ status: "answered", text: "산책 옷", answer: { status: "evaluated", result: null, catalogMatches: null, ...answer } });
const result = (recommended, needsCheck = []) => ({ recommended, needsCheck, excluded: [{}] });

test("기다리는 중과 실패를 구분해 알리고, 알릴 것이 없으면 띄우지 않는다", () => {
  assert.equal(talkNotice({ status: "sending", text: "산책 옷" }).kind, "sending");
  assert.equal(talkNotice({ status: "failed", text: "산책 옷", message: "" }).kind, "failed");
  assert.equal(talkNotice(null), null);
  assert.equal(talkNotice({ status: "restored", text: "산책 옷", reply: "" }), null);
});

test("추천한 상품이 있을 때만 다 골랐다고 하고, 개수에 제외한 옷은 넣지 않는다", () => {
  assert.equal(talkNotice(answered({ result: result([{}, {}], [{}]) })).action, "2개 보기");
  assert.equal(talkNotice(answered({ status: "searched", catalogMatches: { items: [{}], total: 9 } })).action, "1개 보기");
  assert.equal(talkNotice(answered({ result: result([], [{}]) })).kind, "reply");
  assert.equal(talkNotice(answered({ status: "clarification" })).kind, "reply");
  assert.equal(talkNotice(answered({ result: result([]) })).kind, "failed");
});
