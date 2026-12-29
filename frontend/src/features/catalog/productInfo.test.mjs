import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`${name.slice(2)}.ts`, src).href : name, context),
});
const { products } = await import("../../entities/product/shopProducts.ts");
const { hasExampleIngredients } = await import("../../entities/product/exampleIngredients.ts");
const { mainIngredients, reviewSummary, usedExampleIngredients } = await import("./productInfo.ts");

test("예시 원료라고 표시하는 상품은 와이즈테일, 뽀시래기, 조공 3개뿐이다", () => {
  const names = products.filter(({ productId }) => hasExampleIngredients(productId)).map(({ name }) => name.split(" ")[0]);
  assert.deepEqual(names.sort(), ["뽀시래기", "와이즈테일", "조공"]);
});

test("원료가 없거나 판정을 못 불러왔으면 예시 원료로 판정했다고 하지 않는다", () => {
  const dog = { allergyStatus: "has" };
  const wisetail = "196f2992-c674-406e-88fe-27974e82c5f3";
  const read = (rows) => ({ verdict: "safe", reason: null, allergens: [], ingredients: rows });
  assert.equal(usedExampleIngredients({ [wisetail]: read([{ rawName: "닭고기 45%", verdict: "safe" }]) }, dog), true);
  assert.equal(usedExampleIngredients({ [wisetail]: read([]) }, dog), false);
  assert.equal(usedExampleIngredients({ [wisetail]: "failed" }, dog), false);
  const unknownPet = { ...read([{ rawName: "닭고기 45%", verdict: "unknown" }]), verdict: "unknown", reason: "pet_allergy_unknown" };
  assert.equal(usedExampleIngredients({ [wisetail]: unknownPet }, dog), false);
  // 알레르기가 없으면 원료를 비교하지 않는다
  assert.equal(usedExampleIngredients({ [wisetail]: read([{ rawName: "닭고기 45%", verdict: "safe" }]) }, { allergyStatus: "none" }), false);
});

test("등록된 후기와 원료가 없으면 지어내지 않는다", () => {
  assert.equal(reviewSummary("9a2c2ed3-1763-4c66-8560-1b4aca85c5db"), null);
  assert.deepEqual(mainIngredients("9a2c2ed3-1763-4c66-8560-1b4aca85c5db"), ["산양유"]);
  assert.deepEqual(mainIngredients("a746bfb2-9bdb-4675-af52-ba24578683e7"), []);
  assert.deepEqual(mainIngredients("a0b5c680-d5bd-4dda-aabe-c6992958610e"), ["연어"]);
});
