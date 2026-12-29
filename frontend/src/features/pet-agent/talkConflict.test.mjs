import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// 답을 늦춘 채 화면을 떠났다 돌아오는 순서를 만든다. effect는 훅을 부를 때 바로 실행한다.
const mocks = {
  react: `
    export const useEffect = run => run();
    export const useLayoutEffect = run => { globalThis.leave = run(); };
    export const useSyncExternalStore = (_, read) => read();
  `,
  "@/lib/apiClient": "export class ApiError extends Error { constructor(status) { super(); this.status = status; } }",
  "@/entities/session/sessionStore": "export const getAuthSnapshot = () => ({}); export const subscribeAuth = () => {};",
  "../workspaceStorage": `
    export const readChatSessionId = () => undefined;
    export const rememberChatSession = () => {};
    export const forgetChatSession = () => {};
  `,
  "../shoppingApi": `
    export const prepareStock = () => {};
    export const sendShoppingTurn = (...args) => new Promise((resolve, reject) => globalThis.sent.push({ args, resolve, reject }));
    export const fetchChatSession = async () => globalThis.latest();
  `,
};
registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) {
      return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(mocks[name]) };
    }
    return next(/^\.\.?\/[^.]+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { ApiError } = await import("@/lib/apiClient");
const { useShoppingTurn: openTalk } = await import("./hooks/useShoppingTurn.ts");
const { resetTalk } = await import("./talkStore.ts");

const settle = () => new Promise((resolve) => setImmediate(resolve));
/** 입력칸이 있는 대화 화면 하나 */
function screen(draft = "") {
  const page = { draft, render: () => openTalk("p1", '["u1","p1"]', (change) => { page.draft = change(page.draft); }) };
  page.render();
  page.leave = globalThis.leave;
  return page;
}
async function talkThenAsk(page) {
  await settle();
  void page.render().send("산책 옷");
  globalThis.sent[0].resolve({ petId: "p1", sessionId: "s1", reply: "골랐어요", conditions: [], status: "clarification", result: null });
  await settle();
  void page.render().send("더 따뜻한 옷");
}
const conflict = async () => {
  globalThis.sent[1].reject(new ApiError(409));
  await settle();
};
const latest = () => ({ petId: "p1", sessionId: "s1", messages: [{ role: "user", text: "산책 옷" }, { role: "assistant", text: "골랐어요" }] });

test.beforeEach(() => {
  resetTalk();
  globalThis.sent = [];
  globalThis.latest = latest;
});

test("답이 오기 전에 돌아온 화면에서 저장이 충돌하면, 지금 화면에 질문을 되돌리고 다시 보내지 않는다", async () => {
  const before = screen();
  await talkThenAsk(before);
  before.leave();
  await settle();
  const now = screen();
  await conflict();

  assert.equal(now.render().turn.unsent, "더 따뜻한 옷");
  assert.equal(now.draft, "더 따뜻한 옷");
  assert.equal(before.draft, "");
  assert.equal(globalThis.sent.length, 2);
});

test("새로 쓰던 글은 덮어쓰지 않고, 충돌한 질문은 다시 시도할 수 있게 남긴다", async () => {
  const page = screen("새로 쓰는 글");
  await talkThenAsk(page);
  await conflict();
  assert.equal(page.render().turn.unsent, "더 따뜻한 옷");
  assert.equal(page.draft, "새로 쓰는 글");
});

test("다른 화면에 있을 때 충돌하거나 최신 대화를 못 불러와도, 돌아오면 질문이 남아 있다", async () => {
  for (const [read, status] of [[latest, "restored"], [() => { throw new Error(); }, "failed"]]) {
    resetTalk();
    globalThis.sent = [];
    globalThis.latest = read;
    const before = screen();
    await talkThenAsk(before);
    before.leave();
    await conflict();
    const now = screen();
    assert.equal(now.render().turn.status, status);
    assert.equal(now.draft, "더 따뜻한 옷");
  }
});
