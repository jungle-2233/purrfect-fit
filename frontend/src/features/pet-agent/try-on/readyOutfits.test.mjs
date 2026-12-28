// 실행: node --test src/features/pet-agent/try-on/readyOutfits.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { outfitsInOrder, tryOnIds } from "./readyOutfits.ts";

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

test("입혀보기 버튼이 있는 상품만 보이는 순서대로 고른다", () => {
  const products = [
    { productId: "옷1", actionLabel: "입혀보기" },
    { productId: "사료", actionLabel: "먹여보기" },
    { productId: "옷2", actionLabel: "입혀보기" },
  ];
  assert.deepEqual(tryOnIds("recommend", products), ["옷1", "옷2"]);
  const answer = { result: { recommended: [{ productId: "a" }], needsCheck: [{ productId: "b" }], excluded: [{ productId: "c" }] } };
  assert.deepEqual(tryOnIds("results", products, answer), ["a", "b"]);
  assert.deepEqual(tryOnIds("results", products), []);
  assert.deepEqual(tryOnIds("closet", products, answer), ["옷1", "옷2"]);
});
