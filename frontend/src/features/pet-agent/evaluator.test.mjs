import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(name, context);
  },
});
const { evaluateCatalog } = await import("./evaluator.ts");
hooks.deregister();

test("예시 비교에서 등록 프로필의 알레르기와 선호를 읽는다", () => {
  const product = {
    category: "snack",
    tags: ["soft_texture"],
    unknownIngredients: [],
    price: 5000,
    sizeVerdict: "not_applicable",
    sizeReason: "간식",
  };
  const result = evaluateCatalog({
    catalog: [
      { ...product, productId: "chicken-snack", ingredients: ["닭"] },
      { ...product, productId: "salmon-snack", ingredients: ["연어"] },
    ],
    pet: {
      petId: "00000000-0000-0000-0000-000000000201",
      allergies: [{ code: "chicken", name: "닭" }],
      preferences: { like: ["부드러운 식감"], dislike: [] },
    },
    activeConditions: [],
    categoryTab: "snack",
    pinnedIds: [],
    previousRecommendedIds: [],
    dismissedMismatchIds: [],
    scenarioId: "default",
  });

  assert.deepEqual(result.excluded.map(({ product }) => product.productId), ["chicken-snack"]);
  assert.ok(result.recommended[0]?.reasons.includes("프로필 선호 반영: 부드러운 식감"));
});
