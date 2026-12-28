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
const { products } = await import("../../entities/product/shopProducts.ts");
const { exampleReviews } = await import("./exampleReviews.ts");
const { isEdible, petFit, pricePer100g, rankForPet, similarReviews } = await import("./petFit.ts");

const dog = { name: "초코", weightKg: 4.2, allergyStatus: "has", allergies: ["닭"] };
const find = (id) => products.find((product) => product.productId === id);

test("비슷한 아이는 몸무게 차이 1kg까지이고, 몸무게를 모르면 고르지 않는다", () => {
  const reviews = [3.1, 3.2, 5.2, 5.3].map((weightKg) => ({ weightKg }));
  assert.deepEqual(similarReviews(reviews, 4.2).map((review) => review.weightKg), [3.2, 5.2]);
  assert.deepEqual(similarReviews(reviews, null), []);
});

// 간식 판정 API가 준 결과. 여기에 없는 상품은 못 불러온 것이다.
const WISETAIL = "196f2992-c674-406e-88fe-27974e82c5f3";
const result = (verdict, reason = null, allergens = []) => ({ verdict, reason, allergens, ingredients: [] });
const all = (verdict) => Object.fromEntries(products.filter(isEdible).map(({ productId }) => [productId, verdict]));

test("알레르기 원료가 든 상품은 후기가 좋아도 추천하지 않고 맨 아래로 간다", () => {
  const ranked = rankForPet(products.filter(isEdible), dog, { ...all(result("safe")), [WISETAIL]: result("has", null, ["닭"]) });
  assert.equal(ranked.at(-1).item.productId, WISETAIL);
  assert.deepEqual([ranked.at(-1).fit.tone, ranked.at(-1).fit.badge], ["bad", "닭 포함"]);
  assert.ok(ranked.some(({ fit }) => fit.recommended));
});

test("판정이 unknown이거나 못 불러왔으면 추천하지 않는다", () => {
  const reasons = ["pet_allergy_unknown", "no_ingredients", "unlisted_allergy", "unread_ingredient", "egg_with_chicken"];
  for (const verdicts of [...reasons.map((reason) => all(result("unknown", reason))), all("failed"), {}]) {
    for (const { fit } of rankForPet(products.filter(isEdible), dog, verdicts)) {
      assert.equal(fit.tone, "check");
      assert.ok(fit.badge);
      assert.equal(fit.recommended, false);
    }
  }
});

test("알레르기가 없는 아이에게는 원료 이름 대신 알레르기 없음이라고 한다", () => {
  const healthy = { ...dog, allergyStatus: "none", allergies: [] };
  assert.equal(petFit(find(WISETAIL), healthy, all(result("safe"))).badge, "알레르기 없음");
});

test("100g당 가격을 계산하고 무게를 모르면 null이다", () => {
  assert.equal(pricePer100g(find("a0b5c680-d5bd-4dda-aabe-c6992958610e")), 19500);
  assert.equal(pricePer100g(find("196f2992-c674-406e-88fe-27974e82c5f3")), 2069);
  assert.equal(pricePer100g(find("9a2c2ed3-1763-4c66-8560-1b4aca85c5db")), 8333);
  assert.equal(pricePer100g(find("a746bfb2-9bdb-4675-af52-ba24578683e7")), null);
});

test("모든 상품에 예시 후기가 있다", () => {
  for (const item of products) {
    assert.ok(exampleReviews(item.productId).length > 0, item.productId);
    for (const review of exampleReviews(item.productId)) assert.ok(item.choices.includes(review.option), item.productId);
  }
});

test("추가한 네 상품의 상세 후기 수와 홈·추천 표본 수가 일치한다", async () => {
  const { SAMPLE_CATALOG } = await import("../../entities/product/catalog.ts");
  const { getHomeProductMeta } = await import("./homeData.ts");
  for (const [id, count] of [
    ["d489b7d8-5fcf-460a-9486-417548256161", 4], ["5047062e-0e8e-476c-be72-ea29012289c4", 1],
    ["9a2c2ed3-1763-4c66-8560-1b4aca85c5db", 3], ["674e4aaf-8f21-45b7-940a-fd16489f09a6", 1],
  ]) {
    const sample = SAMPLE_CATALOG.find(item => item.productId === id);
    assert.equal(exampleReviews(id).length, count, id);
    assert.equal(sample.review.sampleCount, count, id);
    assert.equal(getHomeProductMeta(find(id)).reviewCount, count, id);
  }
});

