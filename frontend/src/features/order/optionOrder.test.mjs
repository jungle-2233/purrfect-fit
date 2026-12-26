import test from "node:test";
import assert from "node:assert/strict";
import { parseOrder } from "./directOrder.ts";

test("상품 상세에서 선택한 옵션 ID와 수량을 유지한다", () => {
  const order = parseOrder({ product: "p", optionId: "o", quantity: "3" });
  assert.equal(order.kind, "direct");
  assert.equal(order.line.optionId, "o");
  assert.equal(order.line.quantity, 3);
});

test("찜 여러 상품의 옵션 ID 순서를 유지하고 누락을 거부한다", () => {
  const product = ["a", "b"];
  const order = parseOrder({ product, optionId: ["x", "y"] });
  assert.deepEqual(order.lines.map(line => line.optionId), ["x", "y"]);
  assert.equal(parseOrder({ product, optionId: ["x"] }).kind, "invalid-option");
});
test("즉시 구매 주소의 상품 누락과 옵션 오류를 수량 오류와 구분한다", () => {
  assert.equal(parseOrder({ optionId: "id" }).kind, "invalid-product");
  for (const optionId of ["", undefined, ["x", "y"]]) {
    assert.equal(parseOrder({ product: "p", optionId }).kind, "invalid-option");
  }
});
