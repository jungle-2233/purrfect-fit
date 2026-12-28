import assert from "node:assert/strict";
import test from "node:test";
import { resolveQuickOption } from "./quickAdd.ts";
import { summarize, updateCart } from "./cart.ts";

const small = { optionId: "small", name: "S", stock: 2, extraPrice: 0 };
const medium = { optionId: "medium", name: "M", stock: 1, extraPrice: 2000 };
const detail = { isSoldOut: false, options: [small, medium] };

test("빠른 담기는 현재 서버가 반환한 옵션 ID를 사용하고 합산 재고와 추가금을 확인한다", () => {
  const option = resolveQuickOption(detail, "M");
  assert.equal(option.optionId, medium.optionId);
  const items = [{ ...detail, productId: "product", choices: ["S", "M"], unitPrice: 10000 }];
  const action = { type: "add", productId: "product", optionId: option.optionId, option: option.name };
  const lines = updateCart([], action, items);
  assert.equal(summarize(lines, items).subtotal, 12000);
  assert.throws(() => updateCart(lines, action, items), /재고/);
});

test("품절 상품과 재고 없는 옵션은 다른 옵션으로 대체하지 않는다", () => {
  assert.throws(() => resolveQuickOption({ ...detail, isSoldOut: true }, "M"), /품절/);
  assert.throws(() => resolveQuickOption({ ...detail, options: [] }, "M"), /품절/);
  const options = [small, { ...medium, stock: 0 }];
  assert.throws(() => resolveQuickOption({ ...detail, options }, "M"), /품절/);
});

test("옵션명이 바뀌거나 중복되면 임의로 담지 않고 다시 선택하도록 안내한다", () => {
  assert.throws(() => resolveQuickOption(detail, "L"), /다시 선택/);
  const options = [medium, { ...medium, optionId: "other" }];
  assert.throws(() => resolveQuickOption({ ...detail, options }, "M"), /다시 선택/);
});
