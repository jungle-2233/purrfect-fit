import test from "node:test";
import assert from "node:assert/strict";
import { updateCart } from "./cart.ts";

const line = { productId: "p", optionId: "a", option: "S", quantity: 3 };
const other = { ...line, optionId: "b", selected: false };
const expected = [line, other];
const action = { type: "purchased", expected, items: [{ ...line, quantity: 2 }] };

test("실제 주문 수량만 차감하고 미선택 옵션을 보존한다", () => {
  assert.deepEqual(updateCart(expected, action, []), [{ ...line, quantity: 1 }, other]);
  assert.deepEqual(updateCart(expected, { ...action, items: [line] }, []), [other]);
});

test("주문 중 바뀐 장바구니와 이미 정리된 장바구니는 건드리지 않는다", () => {
  assert.throws(() => updateCart([other], action, []));
  assert.throws(() => updateCart(expected, { ...action, items: [other] }, []));
});
