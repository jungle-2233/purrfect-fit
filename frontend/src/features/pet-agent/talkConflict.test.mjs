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
  "../shoppingApi": `
    export const saveSelections = (...args) => new Promise((resolve, reject) => globalThis.saves.push({ args, resolve, reject }));
    export const prepareStock = (...args) => globalThis.prepareStock(...args);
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
const { readSelections, rememberChatSession, forgetChatSession } = await import("./workspaceStorage.ts");
const { useShoppingTurn: openTalk } = await import("./hooks/useShoppingTurn.ts");
const { getTalk, markSending, resetTalk, showTurnProgress, startRequest, stopTurn } = await import("./talkStore.ts");

test("중간 표는 같은 아이와 대화에서만 열람하고 중단하면 원래 선택으로 돌아간다", async () => {
  const { enterTalk } = await import("./talkStore.ts");
  const leave = enterTalk();
  const panel = { sessionId: "s", table: [{ key: "old", selectedIds: ["a"] }] };
  resetTalk({ petId: "p", sessionId: "s", panel });
  const signal = startRequest();
  markSending("여행 준비");
  const event = { kind: "tablePreview", petId: "p", sessionId: "s", table: [{ key: "new" }] };
  showTurnProgress(signal, { ...event, petId: "other" });
  showTurnProgress(signal, { ...event, sessionId: "other" });
  assert.equal(getTalk().turn.preview, undefined);
  showTurnProgress(signal, { kind: "guidance", text: "물을 챙기세요." });
  showTurnProgress(signal, event);
  assert.equal(getTalk().turn.guidance, "물을 챙기세요.");
  assert.deepEqual(getTalk().turn.preview.table, event.table);
  assert.deepEqual(getTalk().turn.progress, []);
  assert.equal(getTalk().panel, panel);
  stopTurn();
  showTurnProgress(signal, event);
  assert.equal(getTalk().turn, null);
  assert.equal(getTalk().panel, panel);
  leave();
  resetTalk();
});

test("재검색은 같은 품목의 수만 갱신하고 다른 품목은 유지한다", () => {
  resetTalk();
  const signal = startRequest();
  markSending("여행 준비");
  const coat = { kind: "catalogChecked", target: "패딩", count: 3 };
  const food = { ...coat, target: "사료", count: 2 };
  const updated = { ...coat, count: 1 };
  for (const event of [coat, food, { ...coat }, updated]) showTurnProgress(signal, event);
  assert.deepEqual(getTalk().turn.progress, [updated, food]);
  resetTalk();
});

test("대기 중에만 작업을 표시하고 취소한 요청의 뒤늦은 이벤트는 무시한다", () => {
  const old = startRequest();
  markSending("첫 질문");
  showTurnProgress(old, "changeChecked");
  assert.deepEqual(getTalk().turn.progress, ["changeChecked"]);
  stopTurn();
  const current = startRequest();
  markSending("다른 질문");
  showTurnProgress(old, "changeChecked");
  showTurnProgress(current, "catalogChecked");
  showTurnProgress(current, "catalogChecked");
  assert.deepEqual(getTalk().turn.progress, ["catalogChecked"]);
  resetTalk();
  showTurnProgress(current, "changeChecked");
  assert.equal(getTalk().turn, null);
});
const panel = await import("./recommendationPanel.ts");

test("품절 후보는 재판정·보충 순서를 유지하고 일반 추천에 중복 표시하지 않는다", () => {
  const cards = ["excluded", "needs_check", "recommended"].map((bucket, i) => ({ bucket, productId: String(i) }));
  const coat = { bucket: "recommended", productId: "coat" };
  const answer = panel.restoredPanel({ messages: [], table: [
    { key: "stock", cards }, { key: "coat", cards: [coat] },
  ] });
  const groups = panel.bagGroups(answer);
  assert.deepEqual(groups.stock.cards, cards);
  assert.deepEqual(groups.recommended, [coat]);
  assert.deepEqual(groups.needsCheck, []);
  assert.deepEqual(groups.excluded, []);
});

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
  const storage = new Map();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    setItem: (k, v) => storage.set(k, v), getItem: k => storage.get(k), removeItem: k => storage.delete(k),
  } });
  resetTalk();
  globalThis.sent = [];
  globalThis.saves = [];
  globalThis.latest = latest;
});

test("재검색 표는 교체하고 선택은 최종 응답에서만 허용하며 연결 실패 시 복구한다", async () => {
  const page = screen();
  await settle();
  const preview = (productId) => ({
    kind: "tablePreview", petId: "p1", sessionId: "s1",
    table: [{ key: "request:1", selectedIds: [], cards: [{ productId, bucket: "recommended" }] }],
  });
  const first = page.render().send("물병");
  const update = globalThis.sent[0].args[5];
  update(preview("a"));
  assert.equal(page.render().panel.result.recommended[0].productId, "a");
  update(preview("b"));
  assert.deepEqual(page.render().panel.result.recommended.map(item => item.productId), ["b"]);
  assert.equal(getTalk().sessionId, undefined);
  globalThis.sent[0].resolve({ ...preview("c"), status: "evaluated", reply: "완료", conditions: [] });
  await first;
  const pick = { key: "request:1", productId: "c", isPicked: true };
  page.render().select(pick);
  const previous = getTalk().panel;
  assert.deepEqual(previous.table[0].selectedIds, ["c"]);
  const next = page.render().send("다른 물병");
  globalThis.sent[1].args[5](preview("d"));
  page.render().select({ ...pick, isPicked: false });
  assert.equal(getTalk().panel, previous);
  globalThis.sent[1].reject(new TypeError("연결 종료"));
  await next;
  assert.equal(page.render().panel, previous);
  assert.equal(getTalk().turn.status, "failed");
  page.leave();
});

test("늦은 교체안 재조회는 새 턴의 가격과 승인 상태를 덮지 않는다", async () => {
  const page = screen();
  await settle();
  const offer = (unitPrice, offerRevision) => ({
    approved: false, unitPrice, offerRevision,
    sourceProductId: "source", sourceOptionId: "old", productId: "p", optionId: "next", quantity: 1,
  });
  const first = page.render().send("대체안 보기");
  globalThis.sent[0].resolve({ ...latest(), replacement: offer(28000, "old"), reply: "이전 가격" });
  await first;

  let finishReview;
  globalThis.latest = () => new Promise(resolve => { finishReview = resolve; });
  const review = page.render().refreshReplacement();
  const second = page.render().send("현재 가격?");
  globalThis.sent[1].resolve({ ...latest(), replacement: null, replacementUnavailable: true, reply: "30,000원" });
  await second;
  finishReview({ ...latest(), replacement: offer(28000, "old") });
  await review;
  assert.equal(getTalk().panel.replacement, null);
  assert.equal(getTalk().panel.replacementUnavailable, true);
  assert.equal(getTalk().turn.answer.reply, "30,000원");
  page.leave();
});

test("버튼 승인 응답을 읽지 못하면 기존 제안을 다시 실행하거나 채팅으로 재시도하지 않는다", async () => {
  const page = screen();
  await settle();
  const confirmation = {
    offerRevision: "revision", sourceProductId: "source", sourceOptionId: "old",
    productId: "p", optionId: "next", quantity: 1, unitPrice: 30000,
  };
  const first = page.render().send("대체안 보기");
  globalThis.sent[0].resolve({
    ...latest(), replacement: { ...confirmation, approved: false }, reply: "30,000원",
  });
  await first;

  const request = page.render().approve(confirmation);
  assert.deepEqual(globalThis.sent[1].args[8], confirmation);
  assert.equal(globalThis.sent[1].args[5], undefined);
  globalThis.sent[1].reject(new TypeError("연결 종료"));
  await request;
  assert.equal(getTalk().panel.replacement, null);
  assert.equal(getTalk().turn.status, "failed");
  assert.equal(getTalk().turn.text, "");
  assert.equal(page.render().approve(confirmation), undefined);
  assert.equal(globalThis.sent.length, 2);
  page.leave();
});

test("상품 없이도 대화 치수를 갱신하고 재측정 대기와 새 대화를 구분한다", async () => {
  const page = screen();
  await settle();
  const measurements = { chestCm: null, neckCm: 24, backCm: 32, weightKg: 5 };
  void page.render().send("체중 변화");
  globalThis.sent[0].resolve({ ...latest(), reply: "재측정", measurements, conditions: [], result: null });
  await settle();
  assert.deepEqual(page.render().measurements, measurements);
  assert.equal(page.render().panel, null);

  globalThis.latest = () => ({ ...latest(), measurements: { ...measurements, chestCm: 38 } });
  await page.render().refreshPanel();
  assert.equal(page.render().measurements.chestCm, 38);
  resetTalk();
  const restored = screen();
  await settle();
  assert.equal(restored.render().measurements.chestCm, 38);
  restored.render().clear();
  assert.equal(restored.render().measurements, undefined);
});

test("같은 보호자·아이·대화에서만 선택과 전체 해제를 복원한다", () => {
  rememberChatSession("a", "s", { food: ["1", "2"] });
  assert.deepEqual(readSelections("a", "s"), { food: ["1", "2"] });
  assert.equal(readSelections("b", "s"), undefined);
  assert.equal(readSelections("a", "other"), undefined);
  rememberChatSession("a", "s", {});
  assert.deepEqual(readSelections("a", "s"), {});
  forgetChatSession("a");
  assert.equal(readSelections("a", "s"), undefined);
});

async function selectableChat() {
  const row = { key: "food", selectedIds: [], cards: ["a", "b"].map(productId => ({ productId, bucket: "recommended" })) };
  const saved = selectedIds => ({ ...latest(), table: [{ ...row, selectedIds }] });
  rememberChatSession('["u1","p1"]', "s1");
  globalThis.latest = () => saved([]);
  const page = screen();
  await settle();
  const pick = (productId, isPicked = true) => page.render().select({ key: "food", productId, isPicked });
  return { page, saved, pick };
}

test("연속 선택은 화면에 즉시 반영하고 이전 저장이 끝나면 최종 선택만 저장한다", async () => {
  const { saved, pick } = await selectableChat();
  const result = getTalk().panel.result;
  pick("a");
  await settle();
  assert.equal(globalThis.saves.length, 1);
  pick("b");
  pick("a", false);
  assert.deepEqual(getTalk().panel.table[0].selectedIds, ["b"]);
  globalThis.saves[0].resolve(saved(["a"]));
  await settle();
  assert.deepEqual(globalThis.saves[1].args[2], { food: ["b"] });
  assert.deepEqual(getTalk().panel.table[0].selectedIds, ["b"]);
  globalThis.saves[1].resolve(saved(["b"]));
  await settle();
  assert.equal(readSelections('["u1","p1"]', "s1"), undefined);
  assert.equal(globalThis.sent.length, 0);
  assert.equal(getTalk().panel.result, result);
});

test("1·3·8초 뒤 재시도하고 실패 안내 후 화면에 돌아오면 자동으로 복구한다", async t => {
  const { saved, pick } = await selectableChat();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  pick("a");
  await settle();
  for (const delay of [1000, 3000, 8000]) {
    const count = globalThis.saves.length;
    globalThis.saves.at(-1).reject(new ApiError(delay === 1000 ? 409 : 503));
    await settle();
    assert.deepEqual(getTalk().panel?.table[0].selectedIds, ["a"]);
    t.mock.timers.tick(delay - 1);
    assert.equal(globalThis.saves.length, count);
    assert.equal(getTalk().saveNotice, null);
    t.mock.timers.tick(1);
    assert.equal(globalThis.saves.length, count + 1);
  }
  globalThis.saves.at(-1).reject(new TypeError("offline"));
  await settle();
  assert.match(getTalk().saveNotice, /저장하지 못했어요/);
  assert.deepEqual(readSelections('["u1","p1"]', "s1"), { food: ["a"] });
  const { resumeSelectionSave } = await import("./hooks/selectionSave.ts");
  resumeSelectionSave();
  globalThis.saves.at(-1).resolve(saved(["a"]));
  await settle();
  assert.equal(getTalk().saveNotice, null);
  assert.equal(readSelections('["u1","p1"]', "s1"), undefined);
});

test("늦게 도착한 조회가 먼저 저장된 최신 선택을 덮지 않는다", async () => {
  const { page, saved, pick } = await selectableChat();
  const read = Promise.withResolvers();
  globalThis.latest = () => read.promise;
  const refreshing = page.render().refreshPanel();
  pick("a");
  await settle();
  globalThis.saves[0].resolve(saved(["a"]));
  await settle();
  read.resolve(saved([]));
  await refreshing;
  assert.deepEqual(getTalk().panel.table[0].selectedIds, ["a"]);
});

test("새 대화에는 이전 저장 결과와 실패 안내가 남지 않는다", async () => {
  const { page, saved, pick } = await selectableChat();
  pick("a");
  await settle();
  page.render().clear();
  globalThis.saves[0].resolve(saved(["a"]));
  await settle();
  assert.equal(getTalk().panel, null);
  assert.equal(getTalk().saveNotice, null);
  assert.equal(readSelections('["u1","p1"]', "s1"), undefined);
});

test("저장 중 대화는 재판정에서 탈락한 상품을 다시 선택하지 않는다", async () => {
  const { page, saved, pick } = await selectableChat();
  pick("a");
  await settle();
  const next = page.render().send("확인");
  assert.equal(globalThis.sent.length, 0);
  globalThis.saves[0].resolve(saved([]));
  await settle();
  assert.deepEqual(globalThis.sent[0].args[7], {});
  globalThis.sent[0].resolve({ ...saved([]), reply: "확인", conditions: [] });
  await next;
  assert.deepEqual(getTalk().panel.table[0].selectedIds, []);
});

test("직접 선택은 대화에 추가하지 않고 치수 재조회 후에도 유지한다", async () => {
  const page = screen();
  await settle();
  const table = [{ key: "food", selectedIds: [], cards: ["a", "b"].map(productId => ({ productId, bucket: "recommended" })) }];
  globalThis.latest = () => ({ ...latest(), table });
  void page.render().send("사료");
  globalThis.sent[0].resolve({ ...latest(), table, reply: "골랐어요", conditions: [] });
  await settle();
  const before = getTalk();
  const { result } = getTalk().panel;
  page.render().select({ key: "food", productId: "a", isPicked: true });
  page.render().select({ key: "food", productId: "b", isPicked: true });
  assert.equal(getTalk().panel.result, result); // 선택만 바꾸면 같은 답변이다(bag.ts의 tastedIn)
  await page.render().refreshPanel();
  assert.deepEqual(getTalk().panel.table[0].selectedIds, ["a", "b"]);
  page.render().select({ key: "food", productId: "a", isPicked: false });
  assert.deepEqual(getTalk().panel.table[0].selectedIds, ["b"]);
  assert.equal(getTalk().turn, before.turn);
  assert.equal(getTalk().conversation, before.conversation);
  assert.equal(globalThis.sent.length, 1);
  page.leave();
});

test("표가 없으면 선택을 생략하고, 전송 실패 시 미동기화된 전체 해제를 유지한다", async () => {
  const page = screen();
  await settle();
  const first = page.render().send("사료");
  const table = [{ key: "food", selectedIds: ["a"], cards: [{ productId: "a", bucket: "recommended" }] }];
  globalThis.sent[0].resolve({ ...latest(), table, reply: "확인", conditions: [] });
  await first;
  page.render().hideResults();
  const next = page.render().send("상품 확인");
  assert.equal(globalThis.sent[1].args[7], undefined);
  globalThis.sent[1].resolve({ ...latest(), table, reply: "확인", conditions: [] });
  await next;

  page.render().select({ key: "food", productId: "a", isPicked: false });
  const failed = page.render().send("다시 확인");
  globalThis.sent[2].reject(new TypeError("연결 끊김"));
  await failed;
  assert.deepEqual(readSelections('["u1","p1"]', "s1"), {});
});

for (const [label, initial, picked] of [["여러 개 선택", [], ["a", "b"]], ["전체 해제", ["a"], []]]) {
  test(`${label}: 동기화 전에는 로컬에서, 턴 성공 뒤에는 서버에서 복원한다`, async () => {
    const owner = '["u1","p1"]';
    const session = selectedIds => ({ ...latest(), table: [{
      key: "food", selectedIds, cards: ["a", "b"].map(productId => ({ productId, bucket: "recommended" })),
    }] });
    const reload = async () => {
      resetTalk();
      const page = screen();
      await settle();
      return page.render();
    };
    rememberChatSession(owner, "s1");
    globalThis.latest = () => session(initial);
    const first = await reload();
    for (const productId of ["a", "b"]) {
      if (initial.includes(productId) !== picked.includes(productId)) first.select({ key: "food", productId, isPicked: picked.includes(productId) });
    }
    assert.equal(globalThis.sent.length, 0);
    const pending = await reload();
    assert.deepEqual(pending.panel.table[0].selectedIds, picked);
    // 복원 직후 자동 저장도 아직 성공하지 못한 상태에서 대화로 동기화한다.
    globalThis.saves.at(-1).reject(new TypeError("offline"));
    await settle();

    const sending = pending.send("고른 상품 확인");
    const request = globalThis.sent[0];
    assert.deepEqual(request.args[7], picked.length ? { food: picked } : {});
    request.resolve({ ...session(picked), reply: "확인했어요", conditions: [] });
    await sending;
    assert.equal(readSelections(owner, "s1"), undefined);
    globalThis.latest = () => session(picked);
    assert.deepEqual((await reload()).panel.table[0].selectedIds, picked);

    // 다른 탭에서 변경된 서버 선택을 이미 전송한 로컬 값으로 덮어쓰지 않는다.
    globalThis.latest = () => session(["b"]);
    assert.deepEqual((await reload()).panel.table[0].selectedIds, ["b"]);
  });
}

test("품절 상담 재시도는 원본 옵션과 수량으로 다시 준비하고 일반 질문을 보내지 않는다", async () => {
  const page = screen();
  const original = { label: "사료", line: { productId: "food", optionId: "1kg", quantity: 2 } };
  const calls = [];
  globalThis.prepareStock = async (pet, option) => {
    calls.push([pet, option]);
    if (calls.length === 1) throw new Error("offline");
    return { sessionId: "stock-session" };
  };
  await page.render().openStock(original);
  assert.equal(page.render().turn.status, "failed");
  await page.render().retry(assert.fail);
  assert.deepEqual(calls, [["p1", original], ["p1", original]]);
  assert.equal(page.render().sessionId, "stock-session");
  assert.equal(globalThis.sent.length, 0);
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
    forgetChatSession('["u1","p1"]');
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
