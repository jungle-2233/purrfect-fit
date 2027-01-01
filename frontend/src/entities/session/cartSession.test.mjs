import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";
import test from "node:test";

registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/") || name === "./authApi" || name === "./privateDraft") {
      const path = name.replace("@/", "../../") + ".ts";
      return { url: new URL(path, import.meta.url).href, shortCircuit: true };
    }
    return next(name, context);
  },
});

async function delayedSession(t) {
  const response = Promise.withResolvers();
  globalThis.window = {};
  t.after(() => { delete globalThis.window; });
  t.mock.method(globalThis, "fetch", url => url.endsWith("/api/auth/me")
    ? response.promise : Promise.resolve(new Response(null, { status: 204 })));
  const store = await import("./sessionStore.ts?" + encodeURIComponent(t.name));
  assert.equal(store.getAuthSnapshot().restoring, true);
  await setImmediate();
  assert.equal(store.getAuthSnapshot().restoring, true);
  return { store, response };
}

test("세션 조회 중 로그아웃하면 로딩을 끝내고 지연된 회원 응답을 무시한다", async t => {
  const { store, response } = await delayedSession(t);
  globalThis.sessionStorage = { "private-draft:a": "쓰던 글", removeItem(key) { delete this[key]; } };
  t.after(() => { delete globalThis.sessionStorage; });
  store.logoutMockSession();
  assert.equal(sessionStorage["private-draft:a"], undefined);
  assert.equal(store.getAuthSnapshot().restoring, false);
  response.resolve(Response.json({ userId: "old" }));
  await setImmediate();
  assert.equal(store.getAuthSnapshot().session, null);
  assert.equal(store.getAuthSnapshot().cartMerge, undefined);
});

test("세션 조회가 늦게 실패해도 비회원 장바구니 대기는 해제된다", async t => {
  const { store, response } = await delayedSession(t);
  response.reject(new Error("offline"));
  await setImmediate();
  assert.equal(store.getAuthSnapshot().restoring, false);
  assert.equal(store.getAuthSnapshot().session, null);
});

test("회원 복원 후 저장소 오류가 나도 계정과 실패 안내를 유지하고 재시도할 수 있다", async t => {
  const { store, response } = await delayedSession(t);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  });
  const storage = { getItem() { throw new Error("blocked"); } };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  response.resolve(Response.json({ userId: "a" }));
  await setImmediate();
  const state = store.getAuthSnapshot();
  assert.equal(state.restoring, false);
  assert.equal(state.session.userId, "a");
  assert.equal(state.cartMerge.status, "failed");
  assert.match(state.cartMerge.message, /저장 설정/);
  storage.getItem = () => null;
  await store.retryCartMerge();
  assert.equal(store.getAuthSnapshot().session.userId, "a");
  assert.equal(store.getAuthSnapshot().cartMerge, undefined);
});

test("잠금 미지원으로 실패해도 병합을 취소하면 로그인과 회원 장바구니를 유지한다", async t => {
  const { store, response } = await delayedSession(t);
  const storage = { getItem: key => key.endsWith(":guest") ? "[]" : null };
  const removed = [];
  for (const [key, value] of Object.entries({
    localStorage: storage, sessionStorage: { removeItem: key => removed.push(key) }, navigator: {},
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  response.resolve(Response.json({ userId: "a" }));
  await setImmediate();
  assert.equal(store.getAuthSnapshot().cartMerge.status, "failed");
  store.cancelCartMerge();
  assert.equal(store.getAuthSnapshot().session.userId, "a");
  assert.equal(store.getAuthSnapshot().cartMerge, undefined);
  assert.deepEqual(removed, ["pawfit-cart-v2:guest-checkout"]);
});
