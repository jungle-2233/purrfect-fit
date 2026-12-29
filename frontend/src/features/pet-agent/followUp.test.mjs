import test from "node:test";
import assert from "node:assert/strict";
import { dismissalKey, exampleFollowUp, followUpText, postpone, wasPostponed } from "./followUp.ts";

test("14일은 2주로, 15일은 실제 일수로 안내한다", () => {
  assert.equal(exampleFollowUp(null), null);
  assert.equal(followUpText(exampleFollowUp("loss")), "살 빠졌다고 한 지 2주 됐어요. 몸무게를 다시 재 볼까요?");
  assert.match(followUpText({ ...exampleFollowUp("gain"), days: 15 }), /살쪘다고 한 지 15일/);
});

test("나중에는 같은 반려견의 같은 변화만 당일 숨긴다", t => {
  const entries = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => entries.get(key), setItem: (key, value) => entries.set(key, value),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  const key = dismissalKey("a", "1");
  const today = "2026-12-29";
  postpone(key, today);
  assert.ok(wasPostponed(key, today));
  assert.ok(!wasPostponed(key, "2026-12-30"));
  assert.ok(!wasPostponed(dismissalKey("b", "1"), today));
  assert.ok(!wasPostponed(dismissalKey("a", "2"), today));
  Object.defineProperty(globalThis, "localStorage", { get() { throw new Error("blocked"); } });
  assert.doesNotThrow(() => postpone(key, today));
  assert.ok(!wasPostponed(key, today));
});
