// 실행: node --test src/features/walk/hooks/useWalkLive.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const fakes = {
  react: `
    export const useState = (first) => [typeof first === "function" ? first() : first, () => {}];
    export const useRef = (first) => ({ current: first });
    export const useEffect = (run) => { run(); };`,
  "../live": `export const connectWalk = (walkId, handlers) => { globalThis.handlers = handlers; return { move() {}, wear() {}, close() {} }; };`,
  "../step": `export const createMeeting = () => ({ lead() {}, connect() {}, disconnect() {} });`,
};
registerHooks({
  resolve: (name, context, next) => name in fakes
    ? { url: `data:text/javascript,${encodeURIComponent(fakes[name])}`, shortCircuit: true }
    : next(name, context),
});
const { useWalkLive } = await import("./useWalkLive.ts");

test("친구가 들어오거나 나가면 모임을 다시 받는다. 참가를 취소한 친구가 들판에 남지 않는다", () => {
  let count = 0;
  useWalkLive("walk", async () => { count++; }, null);
  for (const type of ["came", "left"]) globalThis.handlers.onMessage({ type, memberId: "friend" });
  globalThis.handlers.onMessage({ type: "said", memberId: "friend", text: "안녕" });
  assert.equal(count, 2);
});
