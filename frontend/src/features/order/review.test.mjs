import assert from "node:assert/strict";
import test from "node:test";
import { checkChanges, editOrder, reviewLines, returnPath } from "./review.ts";
import { checkoutCart, summarize, verifyOrder } from "../../entities/cart/cart.ts";

const line = { productId: "p", option: "M", quantity: 3, optionId: "m" };
const extra = { ...line, optionId: "l", option: "L", quantity: 1 };
const lines = [line, extra];
const original = [{ productId: "p", unitPrice: 18000, choices: ["M", "L"], options: [
  { optionId: "m", name: "M", stock: 3, extraPrice: 1000 },
  { optionId: "l", name: "L", stock: 1, extraPrice: 0 },
] }];
const fresh = [{ ...original[0], unitPrice: 17000, options: original[0].options.map(
  option => ({ ...option, stock: option.stock - 1 }),
) }];

test("같은 상품의 옵션별 직전 가격을 보존하고 이번 변경만 재확인한다", () => {
  const both = [{ ...original[0], unitPrice: 20000 }];
  const first = checkChanges(lines, both, original);
  assert.equal(first.first, 0);
  const same = checkChanges(lines, both, both, first.prices);
  assert.equal(same.first, -1);
  assert.deepEqual([...same.prices], [["m", 19000], ["l", 18000]]);
  const next = structuredClone(both);
  next[0].options[1].extraPrice = 500;
  const second = checkChanges(lines, next, both, same.prices);
  assert.equal(second.first, 1);
  assert.deepEqual([...second.prices], [["m", 19000], ["l", 20000]]);
  const removed = checkChanges([line], next, next, second.prices);
  assert.deepEqual([...removed.prices], [["m", 19000]]);
});

test("가격이 그대로여도 재고가 부족하거나 옵션명이 바뀌면 재확인한다", () => {
  const next = structuredClone(original);
  next[0].options[1].stock = 0;
  const change = checkChanges(lines, next, original);
  assert.equal(change.first, 1);
  assert.equal(change.shortage, true);
  next[0].options[0].name = "M 변경";
  assert.equal(checkChanges(lines, next, original).first, 0);
});

test("가격 인하와 부족·품절을 함께 표시하고 수정 후 새 총액으로 재검증한다", () => {
  const rows = reviewLines(lines, fresh, original);
  assert.deepEqual(rows.map(r => [r.oldPrice, r.price, r.stock, r.blocked]),
    [[19000, 18000, 2, true], [18000, 17000, 0, true]]);
  assert.throws(() => verifyOrder(lines, summarize(lines, original), fresh));
  const reduced = editOrder(editOrder(lines, line, 2), extra, 0);
  assert.equal(reviewLines(reduced, fresh, original)[0].blocked, false);
  const quote = summarize(reduced, fresh);
  assert.equal(verifyOrder(reduced, quote, fresh).total, 39000);
  assert.equal(lines[0].quantity, 3);
});

test("가격만 오르면 재확인 전 기존 금액으로 저장할 수 없다", () => {
  const higher = [{ ...original[0], unitPrice: 19000 }];
  assert.equal(reviewLines(lines, higher, original)[0].oldPrice, 19000);
  assert.throws(() => verifyOrder(lines, summarize(lines, original), higher), /가격/);
});

test("판매 중단과 빈 주문을 막고 구매 경로별로 돌아간다", () => {
  assert.ok(reviewLines(lines, [], original).every(r => r.blocked));
  const empty = editOrder([line], line, 0);
  assert.deepEqual(empty, []);
  assert.throws(() => verifyOrder(empty, summarize(empty, original), original));
  assert.equal(returnPath(), "/cart");
  assert.equal(returnPath([line]), "/products/p");
});

test("구매한 수량만 차감하고 주문에서 뺀 상품은 보존한다", () => {
  const reduced = [{ ...line, quantity: 2 }];
  const checked = verifyOrder(reduced, summarize(reduced, fresh), fresh);
  let raw = JSON.stringify(lines);
  const storage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  const save = () => ({ order: "ok", rollback: () => assert.fail() });
  assert.equal(checkoutCart("cart", lines, checked, save, storage), "ok");
  assert.deepEqual(JSON.parse(raw), [{ ...line, quantity: 1 }, extra]);
  assert.throws(() => checkoutCart("cart", lines, checked, save, storage), /변경/);
  assert.throws(() => checkoutCart("cart", JSON.parse(raw), checked, save, storage), /다시 확인/);
});
