import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(name.slice(2) + ".ts", src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? name + ".ts" : name, context);
  },
});
const { fetchRecommendations } = await import("./api.ts");
const { pickHomeProducts } = await import("./homeProducts.ts");
const { products } = await import("../../entities/product/shopProducts.ts");
const { SAMPLE_CATALOG } = await import("../../entities/product/catalog.ts");
hooks.deregister();

function evaluate(categoryTab, allergens = ["닭"]) {
  return fetchRecommendations({
    pet: allergens === null ? null : { confirmedAllergens: allergens, preferences: [] },
    categoryTab, activeConditions: [], pinnedIds: [], previousRecommendedIds: [],
    dismissedMismatchIds: [], scenarioId: "home",
  });
}

test("기본 옷 탭의 여섯 상품이 쇼핑몰에 같은 가격으로 한 번씩 등록된다", () => {
  const clothes = pickHomeProducts(evaluate("clothes"), true);
  assert.deepEqual(clothes.map(item => item.productId), [
    "prod-baileypet-snowpop", "prod-fleece-allinone", "prod-dogwag-tweed",
    "prod-dogi-mustang", "prod-moyapet-vest", "prod-dogi-neckwarmer",
  ]);
  for (const item of clothes) {
    const matches = products.filter(product => product.productId === item.productId);
    assert.deepEqual(matches.map(product => product.unitPrice), [item.price]);
  }
});

test("연어는 추천하고 보유한 산양유와 닭 알레르기 간식은 구분해 제외한다", () => {
  const { recommended, excluded } = evaluate("snack");
  assert.ok(recommended.some(item => item.product.productId === "prod-thereal-salmon"));
  const milk = excluded.find(item => item.product.productId === "prod-jogong-goatmilk");
  const chicken = excluded.find(item => item.product.productId === "prod-penefit-chicken");
  assert.ok(milk.product.alreadyPurchased && !milk.isSafetyConflict);
  assert.ok(chicken.isSafetyConflict);
  assert.equal(chicken.product.price, 10425);
});

test("프로필 미등록, 알레르기 없음, 연어 알레르기에서도 기본 옷 6개의 순서가 같다", () => {
  const ids = allergens => pickHomeProducts(evaluate("clothes", allergens), true).map(item => item.productId);
  const expected = ids(["닭"]);
  for (const allergens of [null, [], ["연어"]]) assert.deepEqual(ids(allergens), expected);
});

test("공통 카탈로그 상품은 쇼핑몰과 추천 판정에 한 번씩만 들어간다", () => {
  const { recommended, needsCheck, excluded } = evaluate("all");
  const evaluated = [...recommended, ...needsCheck, ...excluded].map(item => item.product.productId);
  const ids = SAMPLE_CATALOG.map(item => item.productId);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(evaluated.sort(), ids.sort());
  for (const id of ids) assert.equal(products.filter(item => item.productId === id).length, 1, id);
  assert.equal(products.find(item => item.productId === "prod-baileypet-snowpop").selected, "M");
  assert.equal(products.find(item => item.productId === "prod-jogong-goatmilk").selected, "15g×4p");
});
