// 실행: node --test src/features/pet-agent/play/useFeeding.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// 먹이는 코드를 불러오는 사이에 여러 번 누르는 순서를 만든다. 상태는 globalThis.foodId에 둔다.
const mocks = {
  react: `
    export const useState = () => [globalThis.foodId, (next) => { globalThis.foodId = typeof next === "function" ? next(globalThis.foodId) : next; }];
    export const useRef = () => globalThis.ref;`,
  "@/components/dog-3d/shownStage": "export const useShownStage = () => ({ stage: globalThis.stage });",
};
registerHooks({
  resolve: (name, context, next) => name in mocks
    ? { url: `data:text/javascript,${encodeURIComponent(mocks[name])}`, shortCircuit: true }
    : next(/^\.\/[^.]+$/.test(name) ? `${name}.ts` : name, context),
});
const { useFeeding: openFeeding } = await import("./useFeeding.ts");

const food = (productId, status = "safe") => ({ productId, name: "연어 육포", category: "snack", allergy: { status } });

/** 음식을 차례로 누른다. 돌려준 함수는 그 순서의 먹이기를 끝낸다 */
function press(...items) {
  const finish = [];
  globalThis.foodId = undefined;
  globalThis.ref = { current: 0 };
  globalThis.stage = { feed: () => new Promise((resolve) => finish.push(resolve)), stopFeeding() {}, react() {} };
  for (const item of items) openFeeding().toggleFed(item);
  return async (at) => { finish[at](); await new Promise(setImmediate); return globalThis.foodId; };
}

test("다 먹으면 먹는 중 표시를 지운다", async () => {
  const finish = press(food("a"));
  assert.equal(globalThis.foodId, "a");
  assert.equal(await finish(0), undefined);
});

test("불러오는 사이에 같은 음식을 세 번 눌러도 먹는 중 표시가 남는다", async () => {
  const finish = press(food("a"), food("a"), food("a")); // 먹이기, 그만, 먹이기
  assert.equal(await finish(0), "a");
  assert.equal(await finish(1), undefined);
});

test("불러오는 사이에 다른 음식을 눌렀다가 돌아와도 먹는 중 표시가 남는다", async () => {
  const finish = press(food("a"), food("b"), food("a"));
  assert.equal(await finish(0), "a");
  assert.equal(await finish(1), "a");
  assert.equal(await finish(2), undefined);
});

test("먹지 않는 음식에는 먹는 중을 붙이지 않는다", () => {
  press(food("a"), food("b", "unknown"));
  assert.equal(globalThis.foodId, undefined);
});
