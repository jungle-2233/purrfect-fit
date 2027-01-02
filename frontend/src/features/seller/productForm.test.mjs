import assert from "node:assert/strict";
import test from "node:test";

const { EMPTY_PRODUCT, emptyRow, oddCells, toProductInput } = await import("./productForm.ts");

const rows = [
  { ...emptyRow("S"), stock: "10" },
  { ...emptyRow("M"), stock: "1,000" },
];
const form = (values) => ({ ...EMPTY_PRODUCT, category: "clothes", name: " 패딩 ", brand: "콩이네", price: "32,000", rows, ...values });
const make = (values) => toProductInput(form(values), "on_sale");

test("치수를 안 적은 옷은 사이즈 없이 보낸다", () => {
  const { input } = make({ keywords: "겨울옷, 패딩, 겨울옷,", ingredients: "닭" });
  assert.deepEqual([input.name, input.price, input.sizes, input.rawIngredients], ["패딩", 32000, null, ""]);
  assert.deepEqual(input.options, [{ name: "S", stock: 10 }, { name: "M", stock: 1000 }]);
  assert.deepEqual(input.searchKeywords, ["겨울옷", "패딩"]);
});

test("치수를 적으면 무엇을 쟀는지 골라야 한다", () => {
  const typed = [{ ...rows[0], chest: "34" }, rows[1]];
  assert.match(make({ rows: typed }).error, /무엇을 잰/);
  assert.equal(make({ rows: typed, basis: "unknown" }).input.sizes.measureType, null);
  assert.equal(make({ rows: typed, basis: "garment" }).input.sizes.rows.length, 2);
});

test("옷이 아니면 재고 하나만 보낸다", () => {
  const { input } = make({ category: "snack", stock: "3", ingredients: " 닭고기 " });
  assert.deepEqual([input.options, input.sizes, input.rawIngredients], [[{ name: "단일 상품", stock: 3 }], null, "닭고기"]);
});

test("빠진 칸을 알려 준다", () => {
  assert.match(make({ category: "" }).error, /어떤 상품/);
  assert.match(make({ price: "무료" }).error, /가격/);
  assert.match(make({ rows: [rows[0], rows[0]] }).error, /두 번/);
  assert.match(make({ rows: [{ ...rows[0], stock: "" }] }).error, /S 재고/);
});

test("작아지는 치수를 찾는다", () => {
  const table = [["S", "34"], ["M", "38~40"], ["L", "36"], ["XL", "50"]].map(([label, chest]) => ({ ...emptyRow(label), chest }));
  assert.deepEqual([...oddCells(table)], ["L.chest"]);
});

test("신발은 발 치수만 보낸다", () => {
  const typed = [{ ...rows[0], chest: "34", footWidth: "3.5" }, rows[1]];
  assert.match(make({ isShoes: true, rows: typed }).error, /무엇을 잰/);
  const { input } = make({ isShoes: true, rows: typed, basis: "body" });
  assert.deepEqual([input.isShoes, input.sizes.rows[0].footWidth, input.sizes.rows[0].chest], [true, "3.5", ""]);
  assert.equal(make({ isShoes: true, rows: [{ ...rows[0], chest: "34" }] }).input.sizes, null);
  assert.equal(make({ category: "snack", stock: "3", isShoes: true }).input.isShoes, false);
});
