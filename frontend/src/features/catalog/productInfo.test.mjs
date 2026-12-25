import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`${name.slice(2)}.ts`, src).href : name, context),
});
const { products, vestId } = await import("../../entities/product/shopProducts.ts");
const { descriptions, mainIngredients, reviewSummary } = await import("./productInfo.ts");

test("패딩 조끼를 뺀 모든 상품에 설명과 특징 3개가 있다", () => {
  const ids = products.map((product) => product.productId).filter((id) => id !== vestId);
  assert.deepEqual(Object.keys(descriptions).sort(), ids.sort());
  for (const id of ids) assert.equal(descriptions[id].features.length, 3, id);
});

test("등록된 후기와 원료가 없으면 지어내지 않는다", () => {
  assert.equal(reviewSummary("prod-jogong-goatmilk"), null);
  assert.deepEqual(mainIngredients("prod-jogong-goatmilk"), ["산양유"]);
  assert.deepEqual(mainIngredients("prod-pposiraegi-cube"), []);
  assert.deepEqual(mainIngredients("prod-thereal-salmon"), ["연어"]);
});
