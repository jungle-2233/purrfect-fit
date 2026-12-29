import assert from "node:assert/strict";
import test from "node:test";
import { distinctProductCount, selectedLines, remainingLines, readLines, summarize, updateCart } from "./cart.ts";

const items = [
  { productId: "vest", choices: ["M", "L"], unitPrice: 39000 },
  { productId: "food", choices: ["1kg"], unitPrice: 11000 },
  { productId: "unknown", choices: ["M"], unitPrice: null },
];
const vest = { productId: "vest", option: "M", quantity: 1 };

test("주문서 이동 시 조끼를 한 번 담고 사료와 조끼만 기본 선택한다", () => {
  const food = { productId: "food", option: "1kg", quantity: 1, selected: false };
  const other = { ...vest, option: "L", quantity: 4 };
  const expected = [food, other];
  const result = updateCart(expected, { type: "prepareOrder", expected, selected: [food, vest], add: vest }, items);
  assert.deepEqual(result, [{ ...food, selected: true }, { ...other, selected: false }, { ...vest, selected: true }]);
  assert.equal(summarize(selectedLines(result), items).subtotal, 50000);
  assert.deepEqual(expected, [food, other]);
});

test("기존 동일 조끼 옵션의 전체 수량을 쓰고 확인 이후 수량 변경을 차단한다", () => {
  const food = { productId: "food", option: "1kg", quantity: 1 };
  const stored = { ...vest, quantity: 3, selected: false };
  const expected = [food, stored];
  const action = { type: "prepareOrder", expected, selected: [food, stored], add: vest };
  const result = updateCart(expected, action, items);
  assert.equal(result[1].quantity, 3);
  assert.equal(summarize(selectedLines(result), items).subtotal, 128000);
  assert.throws(() => updateCart([food, { ...stored, quantity: 2 }], action, items), /장바구니가 변경됐어요/);
});

test("찜 목록에서 선택한 상품을 한꺼번에 담아 10개를 넘어도 기존 선택을 유지한다", () => {
  const existing = [{ ...vest, selected: false, quantity: 9 }];
  const picked = [{ ...vest, option: "L" }, { productId: "food", option: "1kg", quantity: 1 }];
  const batch = { type: "addMany", lines: picked };
  assert.deepEqual(updateCart(existing, batch, items), [...existing, ...picked]);
  const invalid = { type: "addMany", lines: [...picked, { ...vest, option: "invalid" }] };
  assert.throws(() => updateCart(existing, invalid, items), /옵션/);
  assert.deepEqual(existing, [{ ...vest, selected: false, quantity: 9 }]);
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

test("최소 1개를 유지하고 10개를 넘어도 수량을 늘리고 다른 옵션을 담을 수 있다", () => {
  const quantity = (lines, delta) => updateCart(lines, {type: "quantity", line: vest, delta}, items);
  assert.deepEqual(quantity([vest], -1), [vest]);
  const eleven = quantity([{ ...vest, quantity: 10 }], 1);
  assert.equal(eleven[0].quantity, 11);
  assert.equal(summarize(add(eleven, "L"), items).total, 468000);
  assert.equal(quantity(eleven, -1)[0].quantity, 10);
});

test("유효하지 않은 옵션, 가격 미정 상품, 손상된 저장값은 제외한다", () => {
  assert.throws(() => add([], "XL"));
  assert.throws(() => updateCart([], {type: "add", productId: "unknown", option: "M"}, items));
  assert.deepEqual(readLines("invalid", items), []);
  const raw = JSON.stringify([null, {...vest, quantity: -2}, {...vest, option: "S"}, {...vest, unitPrice: 1}]);
  assert.deepEqual(readLines(raw, items), [vest]);
});

test("100개를 추가한 뒤 다시 불러와도 기존 옵션과 선택 상태, 합계가 유지된다", () => {
  const lines = [{ ...vest, quantity: 6 }, { ...vest, option: "L", quantity: 5, selected: false }];
  const added = updateCart(lines, { type: "add", ...vest, quantity: 100 }, items);
  const restored = readLines(JSON.stringify(added), items);
  assert.deepEqual(restored, [{ ...vest, quantity: 106 }, lines[1]]);
  assert.equal(summarize(selectedLines(restored), items).total, 4134000);
  assert.equal(distinctProductCount(restored), 1);
});

test("잘못된 수량은 담기를 거부하고 주문 금액에도 반영하지 않는다", () => {
  for (const quantity of [-1, 0, 1.5, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, NaN]) {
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
