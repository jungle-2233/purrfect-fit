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
const { fetchClosetProducts, fetchRecommendations } = await import("./api.ts");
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
  const clothes = pickHomeProducts(evaluate("clothes"), "clothes");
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
  const ids = allergens => pickHomeProducts(evaluate("clothes", allergens), "clothes").map(item => item.productId);
  const expected = ids(["닭"]);
  for (const allergens of [null, [], ["연어"]]) assert.deepEqual(ids(allergens), expected);
});

test("품절 연어 트릿은 추천에서 빼고 옷장에는 남긴다", () => {
  const id = "prod-drnuto-salmon";
  assert.equal(products.find(item => item.productId === id).soldOut, true);
  for (const tab of ["all", "snack"]) {
    const result = evaluate(tab, []);
    assert.ok(!pickHomeProducts(result, tab).some(item => item.productId === id));
    assert.ok(!result.recommended.some(item => item.product.productId === id));
  }
  assert.ok(fetchClosetProducts("snack").some(item => item.productId === id));
});

test("기본 전체와 옷 탭의 의류가 일치하고 패딩은 옷장과 조건 검색에 남는다", () => {
  const all = evaluate("all");
  const ids = items => items.filter(item => item.category === "clothes").map(item => item.productId).sort();
  assert.deepEqual(ids(pickHomeProducts(all, "all")), ids(pickHomeProducts(evaluate("clothes"), "clothes")));
  for (const id of ["prod-padding-a", "prod-padding-b"]) {
    assert.ok(ids(fetchClosetProducts("clothes")).includes(id));
    assert.ok(ids(pickHomeProducts(all)).includes(id));
  }
});

test("공통 상품은 쇼핑몰에 한 번씩 등록하고 판매 중인 상품만 한 번씩 판정한다", () => {
  const { recommended, needsCheck, excluded } = evaluate("all");
  const evaluated = [...recommended, ...needsCheck, ...excluded].map(item => item.product.productId);
  const ids = SAMPLE_CATALOG.map(item => item.productId);
  assert.equal(new Set(ids).size, ids.length);
  const available = products.filter(item => !item.soldOut).map(item => item.productId);
  assert.deepEqual(evaluated.sort(), ids.filter(id => available.includes(id)).sort());
  for (const id of ids) assert.equal(products.filter(item => item.productId === id).length, 1, id);
  assert.equal(products.find(item => item.productId === "prod-baileypet-snowpop").selected, "M");
  assert.equal(products.find(item => item.productId === "prod-jogong-goatmilk").selected, "15g×4p");
});
