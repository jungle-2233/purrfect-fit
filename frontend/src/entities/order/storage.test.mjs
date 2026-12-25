import assert from "node:assert/strict";
import test from "node:test";
import { orderKey, parseOrders, readOrders, saveReceipt, submitOrder } from "./storage.ts";

function memoryStorage(values) {
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

test("즉시 구매가 완료되면 주문을 저장하고 기존 장바구니를 유지한다", (context) => {
  const cartKey = "pawfit-cart-v1:guest";
  const key = orderKey();
  const direct = { productId: "vest", option: "M", quantity: 1 };
  const originalCart = JSON.stringify([
    { productId: "vest", option: "M", quantity: 2 },
    { productId: "food", option: "1kg", quantity: 3 },
  ]);
  const values = new Map([[cartKey, originalCart]]);
  const storage = memoryStorage(values);
  const receipt = {
    id: "order-1", createdAt: "2026-12-24T12:00:00Z",
    items: [{ ...direct, name: "패딩 조끼", unitPrice: 39000 }],
    subtotal: 39000, shipping: 3000, total: 42000,
  };
  const checkoutCart = context.mock.fn(() => {
    storage.removeItem(cartKey);
    return receipt;
  });

  assert.deepEqual(submitOrder(direct, () => saveReceipt(key, receipt, storage), checkoutCart), receipt);
  assert.deepEqual(readOrders(key, storage), [receipt]);
  assert.equal(storage.getItem(cartKey), originalCart);
  assert.equal(checkoutCart.mock.callCount(), 0);
});

test("마이페이지와 구매 기록은 동일한 주문을 읽고 저장 취소 시 이전 기록을 복원한다", () => {
  const storage = memoryStorage(new Map());
  const key = orderKey("member");
  const first = { id: "first", items: [] };
  const second = { id: "second", items: [] };
  const initial = saveReceipt(key, first, storage);
  const latest = saveReceipt(key, second, storage);
  assert.deepEqual(parseOrders(storage.getItem(key)), [second, first]);
  assert.deepEqual(readOrders(key, storage), [second, first]);
  assert.deepEqual(readOrders(orderKey(), storage), []);
  latest.rollback();
  assert.deepEqual(readOrders(key, storage), [first]);
  initial.rollback();
  assert.equal(storage.getItem(key), null);
});
