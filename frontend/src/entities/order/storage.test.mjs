import assert from "node:assert/strict";
import test from "node:test";
import { checkoutCart, selectedLines, summarize, verifyOrder } from "../cart/cart.ts";
import { orderKey, parseOrders, readOrders, saveReceipt, submitOrder } from "./storage.ts";

function memoryStorage(values) {
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

const cartKey = "pawfit-cart-v1:guest";
const catalog = [{ productId: "vest", choices: ["M", "L"], unitPrice: 39000,
  options: [{ optionId: "medium", name: "M", stock: 1, extraPrice: 0 }] }];
const chosen = { productId: "vest", option: "M", quantity: 1, optionId: "medium" };
const skipped = { ...chosen, optionId: "removed", option: "L", selected: false };

function checkoutFixture(lines) {
  const original = JSON.stringify(lines);
  const storage = memoryStorage(new Map([[cartKey, original]]));
  const receipt = { id: "new", items: selectedLines(lines) };
  const selected = selectedLines(lines);
  const checked = verifyOrder(selected, summarize(selected, catalog), catalog);
  const checkout = () => checkoutCart(cartKey, lines, checked,
    () => saveReceipt(orderKey(), receipt, storage), storage);
  return { storage, original, checkout };
}

test("부분 주문 완료 후 미선택 옵션만 저장하고 선택 옵션만 주문 기록에 남긴다", () => {
  const { storage, checkout } = checkoutFixture([chosen, skipped]);
  const order = checkout();
  assert.deepEqual(order.items, [chosen]);
  assert.deepEqual(readOrders(orderKey(), storage), [order]);
  assert.deepEqual(JSON.parse(storage.getItem(cartKey)), [skipped]);
});

test("전체 주문 완료 후 장바구니 키를 제거한다", () => {
  const { storage, checkout } = checkoutFixture([chosen]);
  const order = checkout();
  assert.equal(storage.getItem(cartKey), null);
  assert.deepEqual(readOrders(orderKey(), storage), [order]);
});

test("주문 저장 실패 시 장바구니를 변경하지 않는다", () => {
  const { storage, original, checkout } = checkoutFixture([chosen, skipped]);
  storage.setItem = () => { throw new Error("주문 저장 실패"); };
  assert.throws(checkout, /주문 저장 실패/);
  assert.equal(storage.getItem(cartKey), original);
  assert.deepEqual(readOrders(orderKey(), storage), []);
});

test("부분 주문 후 장바구니 저장 실패 시 기존 주문 기록을 복원한다", () => {
  const { storage, original, checkout } = checkoutFixture([chosen, skipped]);
  const previous = { id: "previous", items: [] };
  saveReceipt(orderKey(), previous, storage);
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === cartKey) throw new Error("장바구니 저장 실패");
    write(key, value);
  };
  assert.throws(checkout, /장바구니 저장 실패/);
  assert.deepEqual(readOrders(orderKey(), storage), [previous]);
  assert.equal(storage.getItem(cartKey), original);
});

test("전체 주문 후 장바구니 삭제 실패 시 첫 주문을 취소한다", () => {
  const { storage, original, checkout } = checkoutFixture([chosen]);
  const remove = storage.removeItem;
  storage.removeItem = key => {
    if (key === cartKey) throw new Error("장바구니 삭제 실패");
    remove(key);
  };
  assert.throws(checkout, /장바구니 삭제 실패/);
  assert.equal(storage.getItem(orderKey()), null);
  assert.equal(storage.getItem(cartKey), original);
});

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
