import assert from "node:assert/strict";
import test from "node:test";
import { firstPicks, optionToAdd } from "./bag.ts";

const cloth = (productId, recommendedSizeId, availability) => ({
  productId, category: "clothes", isSoldOut: false, size: { status: "fit", recommendedSizeId, availability },
});
const option = (optionId, sizeId, stock = 1) => ({ optionId, sizeId, stock, name: optionId, extraPrice: 0 });

test("처음에는 바로 담을 수 있는 맨 위 옷 한 벌만 고른다", () => {
  const recommended = [cloth("a", null, null), cloth("b", "m", "sold_out"), cloth("c", "m", "available"), cloth("d", "m", "available")];
  assert.deepEqual(firstPicks({ result: { recommended } }), ["c"]);
  assert.deepEqual(firstPicks({ result: null }), []);
  assert.deepEqual(firstPicks(null), []);
});

test("다른 상품군이나 품절 상품에는 추천 사이즈로 담기를 적용하지 않는다", () => {
  const available = cloth("coat", "m", "available");
  const recommended = [
    { ...available, category: "living", productId: "bowl" },
    { ...available, isSoldOut: true, productId: "sold" },
    available,
  ];
  assert.deepEqual(firstPicks({ result: { recommended } }), ["coat"]);
});

test("추천 사이즈의 옵션이 하나이고 재고가 있을 때만 담는다", () => {
  assert.equal(optionToAdd([option("s", "s"), option("m", "m")], "m")?.optionId, "m");
  assert.equal(optionToAdd([option("m", "m", 0)], "m"), null);
  assert.equal(optionToAdd([option("m-red", "m"), option("m-blue", "m")], "m"), null);
  assert.equal(optionToAdd([option("one", null)], null), null);
});
