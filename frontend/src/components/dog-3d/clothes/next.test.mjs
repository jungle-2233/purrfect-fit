// 미리 만들어 둘 옷의 차례를 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { nextInOrder } from "./next.js";

const outfit = (productId, color, sizeLabel) => ({
  item: { productId, color, sizes: ["S", "M", "L", "XL"].map((label) => ({ sizeLabel: label })) },
  sizeLabel,
  baseUrl: "",
});
const names = (outfits) => outfits.map(({ item, sizeLabel }) => `${item.productId} ${item.color} ${sizeLabel}`);
const seen = [outfit("a", "빨강", "M"), outfit("a", "파랑", "M"), outfit("b", "빨강", "S")];

test("안 입었으면 보이는 순서대로 만든다", () => {
  assert.deepEqual(names(nextInOrder(seen, null)), ["a 빨강 M", "a 파랑 M", "b 빨강 S"]);
});

test("입고 있으면 가까운 사이즈, 같은 사이즈의 다른 색상, 다른 상품 순서로 만든다", () => {
  assert.deepEqual(names(nextInOrder(seen, outfit("a", "빨강", "L"))), [
    "a 빨강 M",
    "a 빨강 XL",
    "a 빨강 S",
    "a 빨강 L",
    "a 파랑 L",
    "b 빨강 S",
  ]);
});
