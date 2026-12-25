// 실행: node --test src/features/my-page/frequent.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve: (name, context, next) => next(name.startsWith("@/") ? new URL(`${name.slice(2)}.ts`, src).href : name, context),
});
const { frequentPurchases, withExamples } = await import("./frequent.ts");

const order = (createdAt, ...items) => ({ createdAt, items: items.map(([productId, option]) => ({ productId, option })) });

test("두 번 이상 주문한 상품만 많이 산 순서로 나오고, 옵션은 마지막에 산 것이다", () => {
  const result = frequentPurchases([
    order("2026-12-01T03:00:00Z", ["a", "S"], ["b", "20g"]),
    order("2026-12-20T03:00:00Z", ["a", "M"], ["c", "45g"]),
    order("2026-12-10T03:00:00Z", ["b", "20g"]),
    order("2026-12-05T03:00:00Z", ["b", "20g"]),
  ]);
  assert.deepEqual(result, [
    { productId: "b", option: "20g", times: 3, lastOn: "2026-12-10" },
    { productId: "a", option: "M", times: 2, lastOn: "2026-12-20" },
  ]);
});

test("한 주문에서 옵션을 나눠 사도 한 번으로 센다", () => {
  assert.deepEqual(frequentPurchases([order("2026-12-01T03:00:00Z", ["a", "S"], ["a", "M"])]), []);
});

test("실제로 자주 산 상품은 예시로 또 나오지 않는다", () => {
  const real = [{ productId: "a", times: 2 }];
  assert.deepEqual(withExamples(real, [{ productId: "a", times: 9 }, { productId: "b", times: 3 }]).map(({ times }) => times), [2, 3]);
});
