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
const { EXAMPLE_INGREDIENTS } = await import("./exampleIngredients.ts");
const { exampleReviews } = await import("./exampleReviews.ts");
const { mainIngredients } = await import("./productInfo.ts");
const { isEdible, petFit, pricePer100g, rankForPet, similarReviews } = await import("./petFit.ts");

const dog = { name: "초코", weightKg: 4.2, allergyStatus: "has", allergies: ["닭"] };
const find = (id) => products.find((product) => product.productId === id);

test("비슷한 아이는 몸무게 차이 1kg까지이고, 몸무게를 모르면 고르지 않는다", () => {
  const reviews = [3.1, 3.2, 5.2, 5.3].map((weightKg) => ({ weightKg }));
  assert.deepEqual(similarReviews(reviews, 4.2).map((review) => review.weightKg), [3.2, 5.2]);
  assert.deepEqual(similarReviews(reviews, null), []);
});

test("알레르기 원료가 든 상품은 후기가 좋아도 추천하지 않고 맨 아래로 간다", () => {
  const ranked = rankForPet(products.filter(isEdible), dog);
  assert.equal(ranked.at(-1).item.productId, "prod-wisetail-food");
  assert.equal(ranked.at(-1).fit.tone, "bad");
  for (const { fit } of ranked.filter(({ fit }) => fit.recommended)) assert.equal(fit.verdict.status, "safe");
});

test("원료를 다 읽지 못했거나 알레르기를 모르면 추천하지 않는다", () => {
  assert.equal(petFit(find("prod-pposiraegi-cube"), dog).tone, "check");
  const unknown = { ...dog, allergyStatus: "unknown", allergies: [] };
  assert.ok(products.filter(isEdible).every((item) => !petFit(item, unknown).recommended));
});

test("100g당 가격을 계산하고 무게를 모르면 null이다", () => {
  assert.equal(pricePer100g(find("prod-thereal-salmon")), 19500);
  assert.equal(pricePer100g(find("prod-wisetail-food")), 2069);
  assert.equal(pricePer100g(find("prod-jogong-goatmilk")), 8333);
  assert.equal(pricePer100g(find("prod-pposiraegi-cube")), null);
});

test("모든 상품에 예시 후기가 있고, 먹는 상품의 예시 원료는 등록된 주원료를 담는다", () => {
  for (const item of products) {
    assert.ok(exampleReviews(item.productId).length > 0, item.productId);
    for (const review of exampleReviews(item.productId)) assert.ok(item.choices.includes(review.option), item.productId);
    if (!isEdible(item)) continue;
    for (const name of mainIngredients(item.productId)) assert.ok(EXAMPLE_INGREDIENTS[item.productId].includes(name));
  }
});
