import assert from "node:assert/strict";
import test from "node:test";
import { distinctProductCount, selectedLines, remainingLines, readLines, summarize, updateCart } from "./cart.ts";

const items = [
  { productId: "vest", choices: ["M", "L"], unitPrice: 39000 },
  { productId: "food", choices: ["1kg"], unitPrice: 11000 },
  { productId: "unknown", choices: ["M"], unitPrice: null },
];
const vest = { productId: "vest", option: "M", quantity: 1 };

test("찜 목록에서 선택한 상품만 한꺼번에 담고 한도 초과 시 일부도 저장하지 않는다", () => {
  const existing = [{ ...vest, selected: false, quantity: 8 }];
  const picked = [{ ...vest, option: "L" }, { productId: "food", option: "1kg", quantity: 1 }];
  const batch = { type: "addMany", lines: picked };
  assert.deepEqual(updateCart(existing, batch, items), [...existing, ...picked]);
  const full = [{ ...vest, quantity: 9 }];
  assert.throws(() => updateCart(full, batch, items), /10개/);
  assert.deepEqual(full, [{ ...vest, quantity: 9 }]);
});
const add = (lines, option) => updateCart(lines, {type: "add", productId: "vest", option}, items);

test("선택 상태가 다른 옵션은 변경 방향과 관계없이 합친 수량 전체를 미선택으로 둔다", () => {
  const large = { ...vest, option: "L", quantity: 3, selected: false };
  for (const [line, option] of [[vest, "L"], [large, "M"]]) {
    const merged = updateCart([vest, large], { type: "change", line, option }, items);
    assert.deepEqual(merged, [{ ...vest, option, quantity: 4, selected: false }]);
    assert.deepEqual(selectedLines(merged), []);
    const chosen = updateCart(merged, { type: "select", line: merged[0], selected: true }, items);
    assert.equal(selectedLines(chosen)[0].quantity, 4);
  }
});

test("미선택 상품을 다시 담아도 저장 후 자동 선택되지 않는다", () => {
  const merged = add([{ ...vest, selected: false, quantity: 3 }], "M");
  assert.deepEqual(readLines(JSON.stringify(merged), items), [{ ...vest, quantity: 4, selected: false }]);
});

test("장바구니 아이콘은 수량, 옵션, 선택 여부와 관계없이 상품 종류만 센다", () => {
  const food = { productId: "food", option: "1kg", quantity: 5 };
  const large = { ...vest, option: "L", selected: false };
  assert.equal(distinctProductCount([]), 0);
  assert.equal(distinctProductCount([food]), 1);
  assert.equal(distinctProductCount([large]), 1);
  assert.equal(distinctProductCount([food, vest, large]), 2);
});

test("같은 옵션은 합치고 다른 옵션은 분리하며 옵션 변경 시 수량을 보존한다", () => {
  const lines = add(add([vest], "M"), "L");
  assert.deepEqual(lines.map(line => line.quantity), [2, 1]);
  const merged = updateCart(lines, { type: "change", line: lines[1], option: "M" }, items);
  assert.deepEqual(merged, [{...vest, quantity: 3}]);
  assert.equal(vest.quantity, 1);
});

test("5만원부터 무료 배송, 삭제 시 재계산, 빈 장바구니는 0원", () => {
  const food = {productId: "food", option: "1kg", quantity: 1};
  const lines = [vest, food];
  assert.equal(summarize(lines, items).total, 50000);
  const one = updateCart(lines, {type: "remove", line: food}, items);
  assert.equal(summarize(one, items).total, 42000);
  assert.equal(summarize([], items).total, 0);
});

test("수량 하한과 총 10개 제한을 지킨다", () => {
  const quantity = (lines, delta) => updateCart(lines, {type: "quantity", line: vest, delta}, items);
  assert.deepEqual(quantity([vest], -1), [vest]);
  const full = quantity([{...vest, quantity: 9}], 1);
  assert.equal(summarize(full, items).total, 390000);
  assert.deepEqual(quantity(full, 1), full);
  assert.throws(() => add(full, "L"), /10개/);
  assert.equal(quantity(full, -1)[0].quantity, 9);
});

test("유효하지 않은 옵션, 가격 미정 상품, 손상된 저장값은 제외한다", () => {
  assert.throws(() => add([], "XL"));
  assert.throws(() => updateCart([], {type: "add", productId: "unknown", option: "M"}, items));
  assert.deepEqual(readLines("invalid", items), []);
  const raw = JSON.stringify([null, {...vest, quantity: -2}, {...vest, option: "S"}, {...vest, unitPrice: 1}]);
  assert.deepEqual(readLines(raw, items), [vest]);
});

test("여러 개를 담을 때 다른 옵션까지 합산해 8+2는 허용하고 8+3은 거부한다", () => {
  const lines = [{ ...vest, quantity: 6 }, { ...vest, option: "L", quantity: 2 }];
  const addMany = quantity => updateCart(lines, { type: "add", ...vest, quantity }, items);
  const full = addMany(2);
  assert.deepEqual(full.map(line => line.quantity), [8, 2]);
  assert.equal(summarize(full, items).total, 390000);
  assert.throws(() => addMany(3), /10개/);
  assert.deepEqual(lines.map(line => line.quantity), [6, 2]);
});

test("잘못된 수량은 담기를 거부하고 주문 금액에도 반영하지 않는다", () => {
  for (const quantity of [-1, 0, 1.5, 11, NaN]) {
    const invalid = { ...vest, quantity };
    assert.throws(() => updateCart([], { type: "add", ...invalid }, items));
    assert.deepEqual(summarize([invalid, vest], items), summarize([vest], items));
  }
});

test("선택한 옵션만 주문하거나 삭제하고 나머지는 보존한다", () => {
  const lines = updateCart(add([vest], "L"), { type: "select", line: vest, selected: false }, items);
  const restored = readLines(JSON.stringify(lines), items);
  assert.deepEqual(selectedLines(restored), [{ ...vest, option: "L" }]);
  assert.equal(summarize(selectedLines(restored), items).total, 42000);
  const remaining = remainingLines(restored, lines);
  assert.deepEqual(remaining, [{ ...vest, selected: false }]);
  assert.deepEqual(updateCart(lines, { type: "removeMany", expected: lines, all: false }, items), remaining);
  assert.deepEqual(updateCart(lines, { type: "removeMany", expected: lines, all: true }, items), []);
});

test("전체 해제 시 0원, 전체 선택 시 무료배송을 다시 적용한다", () => {
  const lines = updateCart(add([vest], "L"), { type: "select", selected: false }, items);
  assert.equal(summarize(selectedLines(lines), items).total, 0);
  const all = updateCart(lines, { type: "select", selected: true }, items);
  assert.equal(summarize(selectedLines(all), items).total, 78000);
  assert.throws(() => remainingLines(lines, all), /변경/);
});

test("선택 해제한 상품의 수량과 옵션을 바꿔도 선택하지 않는다", () => {
  const lines = [{ ...vest, selected: false }];
  const more = updateCart(lines, { type: "quantity", line: vest, delta: 1 }, items);
  const changed = updateCart(more, { type: "change", line: vest, option: "L" }, items);
  assert.deepEqual(selectedLines(changed), []);
  assert.equal(changed[0].quantity, 2);
});
