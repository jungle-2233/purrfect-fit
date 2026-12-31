// 실행: node --test src/entities/penpal/unreadLetter.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

const fakes = {
  react: `
    export const useEffect = (run) => globalThis.effects.push(run);
    export const useSyncExternalStore = (subscribe, read) => read();`,
  "next/navigation": "export const usePathname = () => '/shop';",
  "@/entities/session/useMockSession": "export const useMockSession = () => ({ session: globalThis.session });",
  "@/lib/apiClient": "export const apiRequest = () => new Promise((done) => globalThis.answers.push(done));",
};
registerHooks({
  resolve: (name, context, next) => name in fakes
    ? { url: `data:text/javascript,${encodeURIComponent(fakes[name])}`, shortCircuit: true }
    : next(name, context),
});
globalThis.window = new EventTarget();
const { setUnreadLetter, useUnreadLetter: hasDot } = await import("./unreadLetter.ts");

let cleanups = [];

/** 화면을 그리기만 한다. 돌려주는 값은 헤더에 점이 보이는지다. */
function draw(userId) {
  globalThis.session = userId && { userId };
  globalThis.effects = [];
  return hasDot();
}

/** 화면을 그리고 useEffect까지 돌린다. */
function show(userId) {
  const isShown = draw(userId);
  cleanups.forEach((clean) => clean?.());
  cleanups = globalThis.effects.map((run) => run());
  return isShown;
}

async function answer(index, hasUnread) {
  globalThis.answers[index]({ hasUnread });
  await new Promise(setImmediate);
}

beforeEach(() => {
  show(null);
  globalThis.answers = [];
});

test("편지를 읽은 뒤 늦게 온 답이 점을 다시 켜지 않는다", async () => {
  show("a");
  await answer(0, true);
  assert.equal(draw("a"), true);

  window.dispatchEvent(new Event("focus"));
  setUnreadLetter(false); // 답을 기다리는 동안 편지를 읽었다
  await answer(1, true);
  assert.equal(draw("a"), false);
});

test("점이 없을 때 받은 편지함도 먼저 물어본 답을 버린다", async () => {
  show("a");
  setUnreadLetter(false);
  await answer(0, true);
  assert.equal(draw("a"), false);
});

test("답의 순서가 뒤집혀도 마지막에 물어본 답을 쓴다", async () => {
  show("a");
  window.dispatchEvent(new Event("focus"));
  await answer(1, false);
  await answer(0, true);
  assert.equal(draw("a"), false);
});

test("로그아웃하고 다른 계정으로 들어오면 앞사람의 점이 보이지 않는다", async () => {
  show("a");
  await answer(0, true);
  window.dispatchEvent(new Event("focus")); // 답이 오기 전에 로그아웃한다
  assert.equal(show(null), false);
  assert.equal(show("b"), false);
  await answer(1, true);
  assert.equal(draw("b"), false);
  await answer(2, true);
  assert.equal(draw("b"), true);
});

test("로그아웃을 거치지 않고 계정이 바뀌어도 첫 화면부터 점을 숨긴다", async () => {
  show("a");
  await answer(0, true);
  assert.equal(show("b"), false);
});
