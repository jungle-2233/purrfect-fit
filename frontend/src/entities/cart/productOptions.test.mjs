import assert from "node:assert/strict";
import test from "node:test";
import { readLines, summarize, updateCart } from "./cart.ts";

const item = {
  productId: "p", choices: ["M", "M", "S"], unitPrice: 10000,
  options: [
    { optionId: "one", name: "M", stock: 2, extraPrice: 1000 },
    { optionId: "two", name: "M", stock: 1, extraPrice: 2000 },
    { optionId: "three", name: "S", stock: 0, extraPrice: 0 },
  ],
};
const first = { productId: "p", optionId: "one", option: "M", quantity: 2 };
const second = { ...first, optionId: "two", quantity: 1 };

test("같은 옵션명도 UUID가 다르면 합치지 않고 추가금을 각각 계산한다", () => {
  const lines = updateCart([first], { type: "add", ...second }, [item]);
  assert.deepEqual(readLines(JSON.stringify(lines)), [first, second]);
  assert.equal(summarize(lines, [item]).subtotal, 34000);
  assert.throws(() => updateCart(lines, { type: "quantity", line: first, delta: 1 }, [item]), /재고/);
  assert.throws(() => updateCart(lines, { type: "change", line: second, optionId: "one", option: "M" }, [item]), /재고/);
});

test("다른 상품 옵션, 재고 초과, 품절은 주문 금액에서 제외한다", () => {
  for (const line of [{ ...first, optionId: "foreign" }, { ...first, quantity: 3 }, { ...second, optionId: "three" }]) {
    assert.equal(summarize([line], [item]).rows.length, 0);
  }
  assert.equal(summarize([first], [{ ...item, soldOut: true }]).rows.length, 0);
});

test("주문에는 ID로 확인한 최신 옵션 이름을 사용하고 기존 브라우저 기록은 이관하지 않는다", () => {
  const old = { ...first, option: "변경 전" };
  assert.equal(summarize([old], [item]).rows[0].line.option, "M");
  assert.deepEqual(readLines(JSON.stringify([{ productId: "p", option: "M", quantity: 1 }])), []);
});
