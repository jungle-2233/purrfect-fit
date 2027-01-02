import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve: (name, context, next) => next(name === "./productForm" ? "./productForm.ts" : name, context),
});

const { EMPTY_PRODUCT, emptyRow, missingCells, missingFields, oddCells, showChestAs, toggleTag, toGirth, toProductInput, toSizeTable } = await import("./productForm.ts");
const { clearDraft, readDraft, saveDraft } = await import("./productDraft.ts");
hooks.deregister();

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

test("안 채운 필수 항목을 모두 알려 준다", () => {
  assert.deepEqual(missingFields(EMPTY_PRODUCT, false), ["상품 종류", "상품 이름", "브랜드", "가격", "대표 사진", "재고"]);
  assert.deepEqual(missingFields(form(), true), []);
  assert.deepEqual(missingFields(form({ rows: [{ ...rows[0], label: " ", chest: "34" }] }), true), ["사이즈 이름", "무엇을 잰 치수인지"]);
  assert.deepEqual(missingFields(form({ category: "snack", stock: "" }), true), ["재고"]);
});

test("함께 고를 수 없는 특징은 새로 고른 것만 남는다", () => {
  const conflicts = [["none", "legs"], ["none", "suit"]];
  assert.deepEqual(toggleTag(["legs", "suit", "warm"], "none", conflicts), ["warm", "none"]);
  assert.deepEqual(toggleTag(["none"], "legs", conflicts), ["legs"]);
  assert.deepEqual(toggleTag(["legs"], "suit", conflicts), ["legs", "suit"]);
  assert.deepEqual(toggleTag(["legs", "suit"], "suit", conflicts), ["legs"]);
});

test("늘어나는 정도는 옷만 보낸다", () => {
  assert.equal(make({ isStretchy: true }).input.isStretchy, true);
  assert.equal(make({ isStretchy: true, isShoes: true }).input.isStretchy, null);
});

test("임시저장은 회원마다 따로 두고, 없던 칸은 빈 값으로 채운다", () => {
  const saved = new Map();
  globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, text) => saved.set(key, text), removeItem: (key) => saved.delete(key) };
  try {
    assert.equal(saveDraft("a", form({ tags: ["velcro"] })), true);
    assert.deepEqual(readDraft("a"), form({ tags: ["velcro"] }));
    assert.equal(readDraft("b"), null);
    saved.set("seller-product-draft:b", JSON.stringify({ name: "간식", tags: [], rows: [{ label: "S" }] }));
    assert.deepEqual(readDraft("b"), { ...EMPTY_PRODUCT, name: "간식", rows: [emptyRow("S")] });
    saved.set("seller-product-draft:b", "{깨진 글");
    assert.equal(readDraft("b"), null);
    clearDraft("a");
    assert.equal(readDraft("a"), null);
  } finally {
    delete globalThis.localStorage;
  }
  assert.equal(saveDraft("a", EMPTY_PRODUCT), false);
});

test("단면은 저장할 때 한 번만 2배로 바꾼다", () => {
  assert.deepEqual(["16", "16.35 cm", "16~18", "", "약 16", "16(±1)"].map(toGirth), ["32", "32.7", "32~36", "", null, null]);
  const typed = [{ ...rows[0], chest: "16", back: "24" }, rows[1]];
  const chestOf = (chest) => make({ rows: typed, basis: "garment", chest }).input.sizes.rows[0].chest;
  assert.deepEqual([chestOf("flat"), chestOf("girth"), typed[0].chest], ["32", "16", "16"]);
  assert.match(make({ rows: typed, basis: "body", chest: "flat" }).error, /가슴둘레로/);
  assert.match(make({ rows: [{ ...rows[0], chest: "약 16" }], basis: "garment", chest: "flat" }).error, /S 가슴 단면/);
});

test("불러온 둘레는 단면을 골라도 2배로 저장하지 않는다", () => {
  const loaded = [["S", "34"], ["M", "40"], ["L", "45.25~47"], ["XL", ""]].map(([label, chest]) => ({ ...emptyRow(label), chest }));
  const chests = (list) => list.map((row) => row.chest);
  const saved = (list, chest) => toSizeTable(list, "garment", false, chest).table.rows.map((row) => row.chest);
  const flat = showChestAs("flat", loaded, loaded);
  assert.deepEqual(chests(flat), ["17", "20", "22.625~23.5", ""]);
  assert.deepEqual(saved(flat, "flat"), chests(loaded));
  const fixed = flat.map((row) => (row.label === "M" ? { ...row, chest: "21" } : row));
  assert.deepEqual(saved(fixed, "flat"), ["34", "42", "45.25~47", ""]);
  assert.deepEqual(chests(showChestAs("girth", flat, loaded)), chests(loaded));
  assert.deepEqual(chests(showChestAs("girth", showChestAs("none", flat, loaded), loaded)), chests(loaded));
  // 둘레 칸에 단면을 먼저 적고 나중에 "단면"을 골라도 적은 숫자는 그대로다
  assert.equal(showChestAs("flat", [{ ...loaded[0], chest: "18" }], loaded)[0].chest, "18");
});

test("판초는 가슴 없이 보내고, 적다 만 칸은 알려만 준다", () => {
  const typed = [{ ...rows[0], chest: "34", back: "24" }, { ...rows[1], chest: "40" }];
  assert.deepEqual(missingCells(typed, "girth"), ["M 등길이"]);
  assert.deepEqual(missingCells([{ ...rows[0], back: "24" }], "none"), []);
  assert.equal(make({ rows: typed, basis: "garment", chest: "none" }).input.sizes.rows[0].chest, "");
  assert.equal(make({ rows: [{ ...rows[0], chest: "34" }], chest: "none" }).input.sizes, null);
});
