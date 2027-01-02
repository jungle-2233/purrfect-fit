// 실행: node --test src/features/pet-agent/try-on/readyOutfits.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../../", import.meta.url);
registerHooks({ resolve: (name, context, next) => next(name.startsWith("@/") ? new URL(`${name.slice(2)}.ts`, src).href : name === "../bag" ? `${name}.ts` : name, context) });
const { askAgainMs, earlyIds, nextAskIn, outfitsInOrder, takeDue, tryOnIds } = await import("./readyOutfits.ts");

const outfitsOf = (...names) => names.map((name) => ({ item: { name }, sizeLabel: "M", baseUrl: "" }));
const ready = [
  { productId: "a", outfits: outfitsOf("a빨강", "a파랑") },
  { productId: "b", outfits: outfitsOf("b빨강", "b파랑") },
  { productId: "c", outfits: [] },
];
const names = (outfits) => outfits.map(({ item }) => item.name);

test("입고 있는 상품은 색상을 모두 먼저, 다른 상품은 처음 색상만 고른다", () => {
  assert.deepEqual(names(outfitsInOrder(ready, null)), ["a빨강", "b빨강"]);
  assert.deepEqual(names(outfitsInOrder(ready, "b")), ["b빨강", "b파랑", "a빨강"]);
});

test("마우스를 올린 상품은 입고 있는 상품보다도 앞에 둔다", () => {
  assert.deepEqual(names(outfitsInOrder(ready, null, "b")), ["b빨강", "a빨강"]);
  assert.deepEqual(names(outfitsInOrder(ready, "a", "b")), ["b빨강", "a빨강", "a파랑"]);
  assert.deepEqual(names(outfitsInOrder(ready, "a", "a")), ["a빨강", "a파랑", "b빨강"]);
  assert.deepEqual(outfitsInOrder(ready, "a", "b").map(({ isAimed }) => Boolean(isAimed)), [true, false, false]);
});

test("입혀보기 버튼이 있는 옷과 하네스만 보이는 순서대로 고른다", () => {
  const products = [
    { productId: "옷1", category: "clothes", actionLabel: "입혀보기" },
    { productId: "사료", category: "food", actionLabel: "먹여보기" },
    { productId: "하네스", category: "harness", actionLabel: "입혀보기" },
    { productId: "옷2", category: "clothes", actionLabel: "입혀보기" },
  ];
  assert.deepEqual(tryOnIds("recommend", products), ["옷1", "하네스", "옷2"]);
  const HARNESS = "d964b07c-392f-51a8-87d5-2221fc47a69a"; // 3D가 준비된 하네스
  const answer = { result: {
    recommended: [{ productId: "a", category: "clothes" }, { productId: "식기", category: "living" }, { productId: HARNESS, category: "outdoor" }, { productId: "이동가방", category: "outdoor" }],
    needsCheck: [{ productId: "간식", category: "snack" }, { productId: "b", category: "clothes" }],
    excluded: [{ productId: "c", category: "clothes" }],
  } };
  assert.deepEqual(tryOnIds("results", products, answer), ["a", HARNESS, "b"]);
  assert.deepEqual(tryOnIds("results", products), []);
  assert.deepEqual(tryOnIds("closet", products, answer), ["옷1", "하네스", "옷2"]);
});

test("다른 화면에서는 곧 입혀볼 것부터 겹치지 않게 고르고, 휴대폰에서는 적게 고른다", () => {
  const seen = ["입은 옷", null, "a", "입은 옷", "b", "c", "d", "e", "f"];
  assert.deepEqual(earlyIds(seen, false), ["입은 옷", "a", "b", "c", "d", "e", "f"]);
  assert.deepEqual(earlyIds(seen, true), ["입은 옷", "a"]);
  assert.deepEqual(earlyIds([null], false), []);
});

test("다시 묻는 간격은 1분까지 늘고, 열 번 물으면 그만둔다", () => {
  assert.deepEqual([1, 2, 3, 9, 10].map(askAgainMs), [15_000, 30_000, 60_000, 60_000, null]);
});

test("보이는 옷만 때가 되었을 때 묻고, 10번 물으면 그만 묻는다", () => {
  const asks = new Map();
  assert.deepEqual(takeDue(["a"], asks, 0), ["a"]);
  assert.deepEqual(takeDue(["a", "b"], asks, 1000), ["b"]);
  assert.equal(nextAskIn(["a", "b"], asks, 1000), 14_000);
  assert.deepEqual(takeDue(["a"], asks, 15_000), ["a"]);
  for (let i = 1; i <= 8; i += 1) takeDue(["a"], asks, i * 100_000);
  assert.equal(nextAskIn(["a"], asks, 900_000), null);
});
