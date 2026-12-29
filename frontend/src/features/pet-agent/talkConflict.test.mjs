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

test("첫 선택 저장 중 다음 상품을 고르면 저장 순서를 지키고 마지막 선택을 유지한다", async () => {
  const page = screen();
  await settle();
  const answer = { petId: "p1", sessionId: "s1", reply: "후보", conditions: [], status: "evaluated",
    table: [{ key: "clothes", cards: [] }] };
  void page.render().send("옷");
  globalThis.sent[0].resolve(answer);
  await settle();
  void page.render().select("clothes", "coat", "패딩");
  void page.render().select("clothes", "vest", "조끼");
  assert.equal(globalThis.sent.length, 2);
  globalThis.sent[1].resolve({ ...answer, reply: "패딩 선택" });
  await settle();
  assert.equal(globalThis.sent.length, 3);
  assert.deepEqual(globalThis.sent[2].args[4], { key: "clothes", productId: "vest" });
  globalThis.sent[2].resolve({ ...answer, reply: "조끼 선택" });
  await settle();
  assert.equal(page.render().turn.answer.reply, "조끼 선택");
  page.leave();
});

test("새 대화를 열면 저장 중인 선택과 대기 중인 선택을 모두 버린다", async () => {
  const page = screen();
  await settle();
  void page.render().send("옷");
  const answer = { petId: "p1", sessionId: "s1", reply: "후보", conditions: [], status: "evaluated",
    table: [{ key: "clothes", cards: [] }] };
  globalThis.sent[0].resolve(answer);
  await settle();
  void page.render().select("clothes", "coat", "패딩");
  void page.render().select("clothes", "vest", "조끼");
  page.render().clear();
  globalThis.sent[1].resolve(answer);
  await settle();
  assert.equal(globalThis.sent.length, 2);
  assert.equal(page.render().turn, null);
  page.leave();
});

test("직접 선택 뒤 늦은 답과 세션을 버린다", async () => {
  const page = screen();
  await settle();
  const answer = { petId: "p1", sessionId: "s1", reply: "후보", conditions: [], status: "evaluated",
    table: [{ key: "clothes", cards: [] }] };
  void page.render().send("옷");
  globalThis.sent[0].resolve(answer);
  await settle();
  void page.render().send("패딩");
  void page.render().select("clothes", "vest", "조끼");
  globalThis.sent[2].resolve({ ...answer, reply: "조끼 선택" });
  globalThis.sent[1].resolve({ ...answer, sessionId: "discard", reply: "패딩 추천" });
  await settle();
  assert.equal(page.render().turn.answer.reply, "조끼 선택");
  void page.render().send("가격은?");
  assert.equal(globalThis.sent[3].args[3], "s1");
  page.leave();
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
