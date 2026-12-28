import test from "node:test";
import assert from "node:assert/strict";
import { reorderHref } from "./reorder.ts";
import { parseOrder } from "../order/directOrder.ts";

test("다시 사기는 주문 당시 옵션 ID를 넘기고 옵션 미기록 또는 품절이면 주문으로 직행하지 않는다", () => {
  const item = { productId: "vest", optionId: "blue-m", option: "M" };
  const url = new URL(reorderHref(item), "http://localhost");
  assert.equal(url.pathname, "/order");
  const order = parseOrder(Object.fromEntries(url.searchParams));
  assert.equal(order.line.optionId, item.optionId);
  assert.equal(order.line.productId, item.productId);
  assert.equal(reorderHref({ productId: "vest" }), "/products/vest");
  assert.equal(reorderHref(item, true), "/products/vest/alternatives");
});
