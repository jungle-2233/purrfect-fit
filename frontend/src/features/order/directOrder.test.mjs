import assert from "node:assert/strict";
import test from "node:test";
import { summarize } from "../../entities/cart/cart.ts";
import { parseOrder } from "./directOrder.ts";

const params = { product: "vest", option: "M" };
const direct = quantity => parseOrder({ ...params, quantity });

test("여러 상품을 즉시 주문하면 상품별 옵션과 수량을 유지한다", () => {
  const product = ["vest", "food"];
  const option = ["L", "1kg"];
  assert.deepEqual(parseOrder({ product, option }), {
    kind: "multiple", lines: [
      { productId: "vest", option: "L", quantity: 1 },
      { productId: "food", option: "1kg", quantity: 1 },
    ],
  });
  assert.equal(parseOrder({ product, option: "L" }).kind, "invalid-option");
  assert.equal(parseOrder({ product, option, quantity: "2" }).kind, "invalid-quantity");
  assert.equal(parseOrder({ product: ["vest", "vest"], option }).kind, "invalid-product");
});

test("찜한 상품 11종을 한 번에 주문할 수 있다", () => {
  const product = Array.from({ length: 11 }, (_, i) => `item-${i}`);
  const order = parseOrder({ product, option: product.map(() => "M") });
  assert.equal(order.kind, "multiple");
  assert.deepEqual(order.lines.map(line => line.productId), product);
});

test("장바구니 주문과 수량을 생략한 기존 즉시 구매 링크를 구분한다", () => {
  assert.equal(parseOrder({}).kind, "cart");
  assert.deepEqual(direct(undefined), {
    kind: "direct", line: { productId: "vest", option: "M", quantity: 1 },
  });
  assert.equal(direct("100").line.quantity, 100);
});

test("즉시 구매 수량이 잘못되면 장바구니 주문으로 전환하지 않는다", () => {
  for (const value of ["", "0", "-1", "1.5", "9007199254740992", "abc", "1e1", " 2 ", ["2", "3"]]) {
    assert.equal(direct(value).kind, "invalid-quantity", String(value));
  }
});

test("즉시 구매 수량으로 상품 금액과 무료 배송을 계산한다", () => {
  const items = [{ productId: "vest", choices: ["M"], unitPrice: 18900 }];
  const quote = summarize([direct("3").line], items);
  assert.equal(quote.subtotal, 56700);
  assert.equal(quote.shipping, 0);
  assert.equal(quote.total, 56700);
});
