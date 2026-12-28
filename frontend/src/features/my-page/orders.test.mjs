// 실행: node --test src/features/my-page/orders.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { statusLabel, withReceived } from "./orders.ts";

test("구매확정한 상품만 배송 완료가 되고 같은 주문의 다른 상품은 그대로다", () => {
  const orders = [
    { orderId: "a", items: [{ id: "1", status: "shipping" }, { id: "2", status: "shipping" }] },
    { orderId: "b", items: [{ id: "3", status: "preparing" }] },
  ];
  const statuses = withReceived(orders, "2").map(({ items }) => items.map(({ status }) => status));
  assert.deepEqual(statuses, [["shipping", "delivered"], ["preparing"]]);
});

test("모르는 배송 상태도 빈칸으로 두지 않는다", () => {
  assert.equal(statusLabel("shipping"), "배송 중");
  assert.equal(statusLabel("cancelled"), "cancelled");
});
