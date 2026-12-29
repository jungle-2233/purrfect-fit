// 실행: node --test src/entities/product/snackVerdictText.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { verdictText, tableNote } = await import("./snackVerdictText.ts");
const { readIngredients } = await import("../../features/catalog/ingredientNames.ts");

const dog = (allergies, more) => ({ name: "콩이", allergyStatus: "has", allergies, unlistedAllergies: [], ...more });
const answer = (verdict, reason, ingredients, allergens = []) => ({
  verdict, reason, allergens, ingredients: ingredients.map(([rawName, mark]) => ({ rawName, verdict: mark })),
});

test("들어 있으면 어떤 알레르기와 원료인지 알려 준다", () => {
  const text = verdictText(answer("has", null, [["치킨 30%", "has"], ["연어", "safe"]], ["닭"]), dog(["닭", "소"]));
  assert.equal(text.title, "콩이가 피해야 할 닭이 들어 있어요");
  assert.match(text.body, /‘치킨’/);
  assert.doesNotMatch(text.body, /연어/);
});

test("안전과 알레르기 없음을 구분한다", () => {
  const safe = answer("safe", null, [["연어", "safe"], ["감자", "safe"]]);
  assert.match(verdictText(safe, dog(["닭"])).body, /원료 2개를 모두 읽고/);
  // 원료를 확인해서 안전한 것이 아니므로 "모두 읽었다"고 하지 않는다
  const none = verdictText(answer("safe", null, []), dog([], { allergyStatus: "none" }));
  assert.equal(none.badge, "알레르기 없음");
  assert.doesNotMatch(none.body, /모두 읽고/);
});

test("모르는 이유마다 할 일을 다르게 알려 준다", () => {
  const body = (reason, rows, pet = dog(["닭"])) => verdictText(answer("unknown", reason, rows), pet).body;
  assert.match(body("pet_allergy_unknown", [], dog([], { allergyStatus: "unknown" })), /‘없어요’를 골라/);
  assert.match(body("no_ingredients", []), /판매자에게 확인/);
  assert.match(body("unread_ingredient", [["연어", "safe"], ["가금류 30%", "unknown"]]), /확인하지 못한 원료 · ‘가금류’\n/);
  assert.match(body("unlisted_allergy", [["연어", "unknown"]], dog(["닭", "산양유"], { unlistedAllergies: ["산양유"] })), /알레르기 · ‘산양유’\n/);
  assert.match(body("egg_with_chicken", [["계란", "unknown"]]), /‘계란’\n.*수의사/);
});

test("원료 표의 안내는 불러오지 못한 것을 숨기지 않는다", () => {
  assert.match(tableNote("failed", dog(["닭"])), /불러오지 못했어요/);
  assert.match(tableNote(null, null), /알레르기를 넣으면/);
});

test("원료를 상품에 적힌 순서로 놓고, 못 읽은 부분이 있으면 읽었다고 하지 않는다", () => {
  const rows = [
    { rawName: "감자", ingredientCode: "potato" },
    { rawName: "육류(닭, 가금류)", ingredientCode: null },
    { rawName: "육류(닭, 가금류)", ingredientCode: "chicken" },
    { rawName: "혼합(소, 닭)", ingredientCode: "beef" },
    { rawName: "혼합(소, 닭)", ingredientCode: "chicken" },
  ];
  assert.deepEqual(readIngredients(rows, "육류(닭, 가금류), 혼합(소, 닭), 감자"), [
    { rawName: "육류(닭, 가금류)", readAs: null },
    { rawName: "혼합(소, 닭)", readAs: "소, 닭" },
    { rawName: "감자", readAs: "감자" },
  ]);
  assert.deepEqual(readIngredients([], null), []);
});
