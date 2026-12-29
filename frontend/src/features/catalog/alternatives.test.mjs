// 실행: node --test src/features/catalog/alternatives.test.mjs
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
const { products: samples } = await import("../../entities/product/shopProducts.ts");
const { mainIngredients } = await import("./productInfo.ts");
const products = samples.map(item => ({ ...item, mainNames: mainIngredients(item.productId) }));
const { cardReasons, findAlternatives: select, noPickReason } = await import("./alternatives.ts");

const SALMON = "a0b5c680-d5bd-4dda-aabe-c6992958610e";
function findAlternatives(item, dog, verdicts, limit) {
  const summaries = dog?.weightKg === 4.2 ? { [SALMON]: { appetite: { well: 3 } } } : {};
  return select(item, dog, verdicts, products, summaries, limit);
}
const result = (verdict, reason = null, allergens = []) => ({ verdict, reason, allergens, ingredients: [] });
// 간식 판정 API가 준 결과. 적지 않은 상품은 원료를 다 읽지 못한 것으로 둔다.
const verdicts = (known) => ({
  ...Object.fromEntries(products.map(({ productId }) => [productId, result("unknown", "unread_ingredient")])),
  ...known,
});

const find = (id) => products.find((product) => product.productId === id);
const dog = (allergies) => ({ name: "콩이", weightKg: 4.2, allergyStatus: "has", allergies });

test("알레르기 원료가 든 상품은 대체 상품에서 빠지고 따로 알려 준다", () => {
  const { picked, excluded } = findAlternatives(find("49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf"), dog(["연어"]), verdicts({ [SALMON]: result("has", null, ["연어"]) }));
  assert.ok(!picked.some(({ item }) => item.productId === "a0b5c680-d5bd-4dda-aabe-c6992958610e"));
  assert.deepEqual(excluded.map(({ productId }) => productId), ["a0b5c680-d5bd-4dda-aabe-c6992958610e"]);
});

test("닭 알레르기인 아이에게는 확인된 상품이 먼저 나온다", () => {
  const { picked } = findAlternatives(find("49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf"), dog(["닭"]), verdicts({ [SALMON]: result("safe") }));
  assert.equal(picked[0].item.productId, "a0b5c680-d5bd-4dda-aabe-c6992958610e");
  assert.equal(picked[0].fit.recommended, true);
});

test("어떤 상품이든 자기 자신, 품절, 가격을 모르는 상품, 다른 종류는 나오지 않는다", () => {
  for (const item of products) {
    for (const { item: other } of findAlternatives(item, null, {}, products.length).picked) {
      assert.notEqual(other.productId, item.productId);
      assert.equal(other.category, item.category);
      assert.ok(!other.soldOut && other.unitPrice !== null, other.productId);
    }
  }
});

test("카드는 원료를 확인하지 못한 상품을 꼭 알려 준다", () => {
  const original = find("49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf");
  const card = (id, allergies) => findAlternatives(original, dog(allergies), verdicts({ [SALMON]: result("safe") }), 9).picked.find(({ item }) => item.productId === id);
  assert.deepEqual(cardReasons(original, card("a0b5c680-d5bd-4dda-aabe-c6992958610e", ["닭"])).map(({ text }) => text), ["닭 없음", "먹던 것과 같은 연어"]);
  assert.deepEqual(cardReasons(original, card("9a2c2ed3-1763-4c66-8560-1b4aca85c5db", ["닭"])), [{ good: false, text: "원료 확인 필요" }]);
});

test("추천이 없으면 몸무게, 후기처럼 실제 이유를 알려 준다", () => {
  const safe = verdicts(Object.fromEntries(products.map(({ productId }) => [productId, result("safe")])));
  const reason = (weightKg, answers = safe) => {
    const pet = { ...dog(["닭"]), name: "두부", weightKg };
    return noPickReason(findAlternatives(find("49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf"), pet, answers).picked[0], pet);
  };
  assert.match(reason(null), /몸무게를 몰라/);
  assert.match(reason(40), /두부와 비슷한 아이의 후기가 아직 없어요/);
  assert.match(reason(4.2, {}), /불러오지 못했어요/);
  assert.match(reason(4.2, verdicts({})), /확실히 확인하지 못했어요/);
});
