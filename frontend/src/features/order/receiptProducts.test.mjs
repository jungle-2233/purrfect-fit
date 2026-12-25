import assert from "node:assert/strict";
import test from "node:test";
import { receiptProducts } from "./receiptProducts.ts";

test("수량과 옵션이 달라도 상품별로 첫 번째 섬네일과 이름만 표시한다", () => {
  const first = { productId: "a", name: "상품", imageUrl: "/a.png", option: "S", quantity: 5 };
  const other = { ...first, productId: "b", imageUrl: "/b.png", quantity: 2 };
  const items = [first, { ...first, option: "M", quantity: 1 }, other];
  assert.deepEqual(receiptProducts(items), [first, other]);
  assert.equal(items.length, 3);
});
