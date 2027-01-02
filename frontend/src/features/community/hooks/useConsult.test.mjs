// 실행: node --test src/features/community/hooks/useConsult.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// 화면 없이 훅만 부른다. draw()마다 상태를 순서대로 다시 읽는다.
const mocks = {
  react: `
    let slots = [], next = 0;
    globalThis.clearSlots = () => { slots = []; };
    globalThis.startDraw = () => { next = 0; };
    export function useState(initial) {
      const index = next++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], (value) => { slots[index] = value; }];
    }
    export const useRef = (initial) => useState({ current: initial })[0];
  `,
  "../api": `
    export const askAi = async (question) => { globalThis.asked.push(question); if (globalThis.isLost) throw new Error("답을 받지 못했다"); return { isUrgent: false }; };
    export const sendConsult = () => new Promise((resolve) => { globalThis.finishSending = () => resolve(["새 목록"]); });
  `,
};
registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(mocks[name]) };
    if (name.startsWith("@/")) return next(new URL(`../../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(name.startsWith(".") && !name.endsWith(".ts") ? `${name}.ts` : name, context);
  },
});
const { useConsult: callHook } = await import("./useConsult.ts");
const { useSubmit: callSubmit } = await import("./useSubmit.ts");
const { ApiError } = await import("../../../lib/apiClient.ts");

const go = (path) => { globalThis.location = new URL(path, "http://localhost"); };

/** 상담 화면에서 보내기를 누르고, 응답이 오기 전에 leave를 한 뒤의 결과를 준다. */
async function sendThen(leave) {
  const sent = [];
  globalThis.asked = [];
  const draw = () => {
    startDraw();
    return callHook("pet-1", (...args) => sent.push(args));
  };
  clearSlots();
  go("/community?consult=new");
  await draw().start("어제부터 토해요", null);
  const sending = draw().send(false);
  await leave(draw);
  finishSending();
  await sending;
  return { sent, lines: draw().turns.map(({ text }) => text), consultId: asked[0].consultId };
}

test("상담 화면에 그대로 있으면 보낸 상담을 연다", async () => {
  const { sent, consultId } = await sendThen(() => {});
  assert.deepEqual(sent, [[["새 목록"], consultId, true]]);
});

// "친구들 소식으로"와 뒤로 가기는 모두 주소만 홈으로 바꾼다
test("보내는 동안 나가면 목록만 바꾸고, 앞으로 가기로 돌아와도 다시 보낼 상담이 없다", async () => {
  for (const path of ["/community", "/community?write=photo", "/products"]) {
    const { sent, lines, consultId } = await sendThen(() => go(path));
    assert.deepEqual(sent, [[["새 목록"], consultId, false]], path);
    assert.deepEqual(lines, [], path);
  }
});

test("보내는 동안 새로 물었으면 새 질문을 그대로 둔다", async () => {
  const { sent, lines } = await sendThen((draw) => draw().start("귀를 긁어요", null));
  assert.equal(sent[0][2], false);
  assert.deepEqual(lines, ["귀를 긁어요"]);
});

test("답을 못 받아 다시 물으면 같은 번호를, 증상을 더하면 새 번호를 쓴다", async (t) => {
  t.mock.method(console, "error", () => {});
  const draw = () => { startDraw(); return callHook("pet-1", () => {}); };
  clearSlots();
  globalThis.asked = [];
  globalThis.isLost = true;
  await draw().start("어제부터 토해요", null);
  globalThis.isLost = false;
  await draw().retry();
  await draw().tell("밥도 안 먹어요");
  const [first, again, more] = asked;
  assert.deepEqual(again, first);
  assert.notEqual(more.consultId, first.consultId);
  assert.deepEqual([more.topic, more.question], [null, "어제부터 토해요\n밥도 안 먹어요"]);
  assert.deepEqual(draw().turns.map(({ text, reply }) => [text, reply !== null]), [["어제부터 토해요", true], ["밥도 안 먹어요", true]]);
});

test("고른 주제와 다른 것을 물으면 물은 말의 주제로 묻는다", async () => {
  const draw = () => { startDraw(); return callHook("pet-1", () => {}); };
  clearSlots();
  globalThis.asked = [];
  await draw().start("포도는 먹어도 돼요", "skin");
  await draw().tell("산책은 얼마나 해요?");
  draw().pick("skin");
  await draw().tell("여기가 빨개요");
  assert.deepEqual(asked.map(({ topic }) => topic), ["food", null, "skin"]);
});

test("하루 횟수를 다 썼을 때만 서버의 안내를 그대로 보여 준다", async () => {
  const draw = () => { startDraw(); return callSubmit(); };
  for (const [status, shown] of [[429, "하루에 20번까지 물을 수 있어요."], [500, "답을 받지 못했어요."]]) {
    clearSlots();
    await draw().submit(async () => { throw new ApiError(status, "하루에 20번까지 물을 수 있어요."); }, "답을 받지 못했어요.");
    assert.equal(draw().error, shown);
  }
});
