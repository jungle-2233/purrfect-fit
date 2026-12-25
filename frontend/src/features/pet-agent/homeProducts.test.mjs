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
hooks.deregister();

function evaluate(categoryTab) {
  return fetchRecommendations({
    pet: { confirmedAllergens: ["닭"], preferences: [] },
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
