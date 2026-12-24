import assert from "node:assert/strict";
import test from "node:test";
import { readOrders, saveReceipt, submitOrder } from "./storage.ts";

test("즉시 구매가 완료되면 주문을 저장하고 기존 장바구니를 유지한다", (context) => {
  const cartKey = "pawfit-cart-v1:guest";
  const orderKey = "pawfit-orders-v1:guest";
  const direct = { productId: "vest", option: "M", quantity: 1 };
  const originalCart = JSON.stringify([
    { productId: "vest", option: "M", quantity: 2 },
    { productId: "food", option: "1kg", quantity: 3 },
  ]);
  const values = new Map([[cartKey, originalCart]]);
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  const receipt = {
    id: "order-1", createdAt: "2026-12-24T12:00:00Z",
    items: [{ ...direct, name: "패딩 조끼", unitPrice: 39000 }],
    subtotal: 39000, shipping: 3000, total: 42000,
  };
  const checkoutCart = context.mock.fn(() => {
    storage.removeItem(cartKey);
    return receipt;
  });

  assert.deepEqual(submitOrder(direct, () => saveReceipt(orderKey, receipt, storage), checkoutCart), receipt);
  assert.deepEqual(readOrders(orderKey, storage), [receipt]);
  assert.equal(storage.getItem(cartKey), originalCart);
  assert.equal(checkoutCart.mock.callCount(), 0);
});
