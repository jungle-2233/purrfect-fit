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
    export const askAi = async () => ({ isUrgent: false });
    export const sendConsult = () => new Promise((resolve) => { globalThis.finishSending = () => resolve("sent-1"); });
    export const fetchMyConsults = async () => ["새 목록"];
    export const askEveryVet = fetchMyConsults;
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

const go = (path) => { globalThis.location = new URL(path, "http://localhost"); };

/** 상담 화면에서 보내기를 누르고, 응답이 오기 전에 leave를 한 뒤의 결과를 준다. */
async function sendThen(leave) {
  const sent = [];
  const draw = () => {
    startDraw();
    return callHook((...args) => sent.push(args));
  };
  clearSlots();
  go("/community?consult=new");
  await draw().start("어제부터 토해요");
  const sending = draw().send(null, false);
  await leave(draw);
  finishSending();
  await sending;
  return { sent, lines: draw().lines };
}

test("상담 화면에 그대로 있으면 보낸 상담을 연다", async () => {
  const { sent } = await sendThen(() => {});
  assert.deepEqual(sent, [[["새 목록"], "sent-1", true]]);
});

// "친구들 소식으로"와 뒤로 가기는 모두 주소만 홈으로 바꾼다
test("보내는 동안 나가면 목록만 바꾸고, 앞으로 가기로 돌아와도 다시 보낼 상담이 없다", async () => {
  for (const path of ["/community", "/community?write=photo", "/products"]) {
    const { sent, lines } = await sendThen(() => go(path));
    assert.deepEqual(sent, [[["새 목록"], "sent-1", false]], path);
    assert.deepEqual(lines, [], path);
  }
});

test("보내는 동안 새로 물었으면 새 질문을 그대로 둔다", async () => {
  const { sent, lines } = await sendThen((draw) => draw().start("귀를 긁어요"));
  assert.equal(sent[0][2], false);
  assert.deepEqual(lines, ["귀를 긁어요"]);
});
