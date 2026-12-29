import assert from "node:assert/strict";
import { test } from "node:test";
import { checkCartStock } from "./cartStock.ts";
import { updateCart } from "../../entities/cart/cart.ts";

const medium = { productId: "vest", optionId: "m", option: "M", selected: false, quantity: 1 };
const large = { productId: "vest", optionId: "l", option: "L", quantity: 3 };
const vest = {
  productId: "vest", name: "조끼", unitPrice: 39000, choices: ["M", "L"],
  options: [
    { optionId: "m", name: "M", stock: 0, extraPrice: 0 },
    { optionId: "l", name: "L", stock: 2, extraPrice: 0 },
  ],
};

test("교체는 품절·가격·수량을 재확인하고 다른 줄과 체크 상태를 유지한다", () => {
  const replacement = { productId: "new", optionId: "n", option: "기본", quantity: 1 };
  const fresh = { productId: "new", unitPrice: 28000, choices: ["기본"],
    options: [{ optionId: "n", name: "기본", extraPrice: 0, stock: 1 }] };
  const action = { type: "replaceSoldOut", line: medium, replacement, unitPrice: 28000 };
  const next = updateCart([large, medium], action, [vest, fresh]);
  assert.deepEqual(next, [large, { ...replacement, selected: false }]);
  assert.throws(() => updateCart(next, action, [vest, fresh]));
  assert.throws(() => updateCart([medium], { ...action, unitPrice: 27000 }, [vest, fresh]));
  assert.throws(() => updateCart([{ ...medium, quantity: 2 }], action, [vest, fresh]));
  assert.throws(() => updateCart([medium], action, [{ ...vest, options: [{ optionId: "m", stock: 1 }] }, fresh]));
});

test("detects an unchecked sold-out option and separates positive stock shortages", () => {
  const result = checkCartStock([medium, large], [vest], []);
  assert.deepEqual(result.newAlerts.map(item => item.label), ["조끼 (M)"]);
  assert.deepEqual(result.shortages, ["조끼 (L) · 3개 중 2개 남음"]);
});

test("reports a new outage after observed restock or removal but not after reload", () => {
  const first = checkCartStock([medium], [vest], []);
  assert.equal(checkCartStock([medium], [vest], first.history).newAlerts.length, 0);
  const stocked = { ...vest, options: vest.options.map(option => ({ ...option, stock: 1 })) };
  const restocked = checkCartStock([medium], [stocked], first.history);
  const removed = checkCartStock([], [], first.history);
  for (const result of [restocked, removed]) {
    assert.deepEqual(result.history, []);
    assert.equal(checkCartStock([medium], [vest], result.history).newAlerts.length, 1);
  }
});

test("returns simultaneous outages together and does not clear history on missing data", () => {
  const soldOut = { ...vest, options: vest.options.map(option => ({ ...option, stock: 0 })) };
  const result = checkCartStock([medium, large], [soldOut], []);
  assert.deepEqual(result.newAlerts.map(item => item.label), ["조끼 (M)", "조끼 (L)"]);
  const unknown = checkCartStock([medium, large], [], result.history);
  assert.deepEqual(unknown.newAlerts, []);
  assert.deepEqual(unknown.history, result.history);
});

test("keeps option alerts until a sold-out product returns to sale", () => {
  const first = checkCartStock([medium], [vest], []);
  const stocked = { ...vest, soldOut: true, options: vest.options.map(option => ({ ...option, stock: 2 })) };
  const blocked = checkCartStock([medium], [stocked], first.history);
  assert.deepEqual(blocked.newAlerts, []);
  assert.deepEqual(blocked.history, first.history);

  const stillBlocked = checkCartStock([medium], [{ ...vest, soldOut: true }], blocked.history);
  assert.deepEqual(stillBlocked.newAlerts, []);

  const resumed = checkCartStock([medium], [{ ...stocked, soldOut: false }], stillBlocked.history);
  assert.deepEqual(resumed.history, []);
  assert.deepEqual(checkCartStock([medium], [vest], resumed.history).newAlerts.map(item => item.label), ["조끼 (M)"]);
});
