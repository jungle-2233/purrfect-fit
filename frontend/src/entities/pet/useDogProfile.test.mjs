import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// 세션별 첫 렌더와 effect를 실행해 보호된 API 호출 여부를 확인한다.
const mocks = {
  react: `
    export const useState = initial => [initial, () => {}];
    export const useEffect = run => run();
  `,
  "@/entities/session/useMockSession": "export const useMockSession = () => globalThis.auth;",
  "./api": `
    export const DOG_PROFILE_CHANGE = "profile-change";
    export function removeOldPhotos() {}
    export const isLoginRequired = () => false;
    export async function fetchDogProfile() { globalThis.requests++; return null; }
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
  globalThis.auth = { checkingSession: true, session: null };
  assert.equal(useDogProfile().status, "loading");
  globalThis.auth.checkingSession = false;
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
