import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// 세션별 첫 렌더와 effect를 실행해 보호된 API 호출 여부를 확인한다.
const mocks = {
  react: `
    export const useState = initial => [initial, next => { globalThis.saved = next; }];
    export const useEffect = run => run();
  `,
  "@/entities/session/useMockSession": "export const useMockSession = () => globalThis.auth;",
  "./api": `
    export const DOG_PROFILE_CHANGE = "profile-change";
    export function removeOldPhotos() {}
    export const isLoginRequired = () => false;
    export async function fetchDogProfile() { globalThis.requests++; return globalThis.answer?.() ?? null; }
  `,
};
registerHooks({
  resolve(name, context, next) {
    if (!Object.hasOwn(mocks, name)) return next(name, context);
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(mocks[name]) };
  },
});
const { useDogProfile } = await import("./useDogProfile.ts");

test("세션 확인 중과 비로그인 상태에서는 여러 화면이 마운트돼도 프로필을 조회하지 않는다", () => {
  globalThis.window = new EventTarget();
  globalThis.requests = 0;
  globalThis.auth = { restoring: true, session: null };
  assert.equal(useDogProfile().status, "loading");
  globalThis.auth.restoring = false;
  const menu = useDogProfile();
  const recommendations = useDogProfile();
  assert.deepEqual(menu, { status: "ready", dog: null, needsLogin: true });
  assert.deepEqual(recommendations, menu);
  window.dispatchEvent(new Event("profile-change"));
  assert.equal(globalThis.requests, 0);

  globalThis.auth.session = { userId: "member" };
  assert.equal(useDogProfile().status, "loading");
  assert.equal(globalThis.requests, 1);
  globalThis.auth.session = null;
  assert.equal(useDogProfile().needsLogin, true);
  assert.equal(globalThis.requests, 1);
});

test("조회가 겹치면 이전 요청의 응답이 늦게 와도 최신 강아지를 덮어쓰지 않는다", async () => {
  const replies = [];
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  globalThis.window = new EventTarget();
  globalThis.auth = { restoring: false, session: { userId: "member" } };
  globalThis.answer = () => new Promise((resolve, reject) => replies.push({ resolve, reject }));
  globalThis.saved = undefined;
  useDogProfile();
  window.dispatchEvent(new Event("profile-change"));
  window.dispatchEvent(new Event("profile-change"));
  await settle();

  replies[0].resolve({ petId: "old" });
  await settle();
  assert.equal(globalThis.saved, undefined); // 최신 응답이 오기 전에 이전 응답을 먼저 보여 주지도 않는다
  replies[2].resolve({ petId: "new" });
  await settle();
  replies[1].reject(new Error("늦은 실패"));
  await settle();
  assert.equal(globalThis.saved.state.dog.petId, "new");
});
